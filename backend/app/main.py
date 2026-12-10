import os
import uuid
from datetime import datetime
from decimal import Decimal
from pathlib import Path
from typing import Optional

from fastapi import Depends, FastAPI, File, HTTPException, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import func, or_
from sqlalchemy.orm import Session, joinedload

from .ai_service import AIUnavailableError, routerai_chat
from .config import settings
from .db import Base, engine, get_db
from .document_parser import extract_text
from .models import (
    Answer, AppSetting, Attachment, CaseDiscussion, CaseParticipant, DoctorProfile,
    FollowUp, MedicalCase, Message, PatientProfile, Rating, User, WalletTransaction,
)
from .schemas import (
    CreateCaseRequest, DoctorProfileUpdate, FollowUpStatusRequest, LoginRequest,
    PatientHelperRequest, RegisterDoctorRequest, RegisterPatientRequest,
    SelectAnswerRequest, SettingsUpdateRequest, TextRequest, VerifyDoctorRequest,
)
from .security import create_access_token, decode_access_token, hash_password, verify_password

app = FastAPI(title=settings.app_name, version="0.1.0")
@app.api_route("/api/health", methods=["GET", "HEAD"])
def health_check():
    return {
        "status": "ok",
        "app": "Ordinatorskaya"
    }
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

bearer = HTTPBearer(auto_error=False)
ALLOWED_EXTENSIONS = {".pdf", ".docx", ".xlsx", ".txt", ".png", ".jpg", ".jpeg"}


def current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer),
    db: Session = Depends(get_db),
) -> User:
    if not credentials:
        raise HTTPException(status_code=401, detail="Требуется авторизация")
    try:
        payload = decode_access_token(credentials.credentials)
        user_id = int(payload.get("sub"))
    except Exception:
        raise HTTPException(status_code=401, detail="Сессия недействительна. Войдите снова.")
    user = db.query(User).options(joinedload(User.doctor_profile)).filter(User.id == user_id).first()
    if not user or not user.is_active:
        raise HTTPException(status_code=401, detail="Пользователь не найден или деактивирован")
    return user


def require_roles(*roles):
    def dependency(user: User = Depends(current_user)):
        if user.role not in roles:
            raise HTTPException(status_code=403, detail="Недостаточно прав")
        return user
    return dependency


def user_dict(user: User):
    result = {
        "id": user.id,
        "email": user.email,
        "full_name": user.full_name,
        "role": user.role,
        "is_active": user.is_active,
    }
    if user.doctor_profile:
        p = user.doctor_profile
        result["doctor_profile"] = {
            "specialty": p.specialty,
            "bio": p.bio or "",
            "qualification": p.qualification or "",
            "is_verified": p.is_verified,
            "rating_average": p.rating_average,
            "rating_count": p.rating_count,
            "answers_count": p.answers_count,
            "followup_price_rub": float(p.followup_price_rub or 0),
            "balance_rub": float(p.balance_rub or 0),
        }
    return result


def doctor_public(user: User):
    p = user.doctor_profile
    if not p:
        return {"id": user.id, "full_name": user.full_name, "specialty": "Не указана"}
    return {
        "id": user.id,
        "full_name": user.full_name,
        "specialty": p.specialty,
        "qualification": p.qualification or "",
        "bio": p.bio or "",
        "rating_average": p.rating_average,
        "rating_count": p.rating_count,
        "answers_count": p.answers_count,
        "followup_price_rub": float(p.followup_price_rub or 0),
        "is_verified": p.is_verified,
    }


def answer_dict(answer: Answer):
    return {
        "id": answer.id,
        "body": answer.body,
        "is_selected": answer.is_selected,
        "reward_rub": float(answer.reward_rub or 0),
        "created_at": answer.created_at.isoformat(),
        "doctor": doctor_public(answer.doctor),
    }


def message_dict(message: Message, viewer: Optional[User] = None):
    sender_name = message.sender_name
    if viewer and viewer.role == "doctor" and message.sender_role == "patient":
        sender_name = "Пациент"
    return {
        "id": message.id,
        "sender_id": message.sender_id,
        "sender_role": message.sender_role,
        "sender_name": sender_name,
        "body": message.body,
        "followup_id": message.followup_id,
        "created_at": message.created_at.isoformat(),
    }


def attachment_dict(item: Attachment):
    return {
        "id": item.id,
        "original_name": item.original_name,
        "content_type": item.content_type,
        "size_bytes": item.size_bytes,
        "created_at": item.created_at.isoformat(),
    }


def doctor_is_case_member(db: Session, case_id: int, doctor_id: int) -> bool:
    participant = db.query(CaseParticipant).filter_by(case_id=case_id, doctor_id=doctor_id).first()
    answer = db.query(Answer).filter_by(case_id=case_id, doctor_id=doctor_id).first()
    return bool(participant or answer)


def ensure_case_access(db: Session, case: MedicalCase, user: User):
    if user.role == "admin" or (user.role == "patient" and case.patient_id == user.id):
        return
    if user.role == "doctor":
        profile = user.doctor_profile
        if profile and profile.is_verified and case.status == "open" and case.share_with_verified_doctors:
            return
        if doctor_is_case_member(db, case.id, user.id):
            return
    raise HTTPException(status_code=403, detail="У вас нет доступа к этому медицинскому случаю")


def ensure_followup_access(followup: FollowUp, user: User):
    if user.role == "admin" or user.id in (followup.patient_id, followup.doctor_id):
        return
    raise HTTPException(status_code=403, detail="Нет доступа к сопровождению")


def case_dict(db: Session, case: MedicalCase, viewer: User):
    answers = db.query(Answer).options(joinedload(Answer.doctor).joinedload(User.doctor_profile)).filter_by(case_id=case.id).order_by(Answer.created_at.asc()).all()
    messages = db.query(Message).filter(Message.case_id == case.id, Message.followup_id.is_(None)).order_by(Message.created_at.asc()).all()
    is_member = viewer.role == "doctor" and doctor_is_case_member(db, case.id, viewer.id)
    discussions = []
    if viewer.role in ("doctor", "admin") and (is_member or viewer.role == "admin"):
        rows = db.query(CaseDiscussion).options(joinedload(CaseDiscussion.doctor)).filter_by(case_id=case.id).order_by(CaseDiscussion.created_at.asc()).all()
        discussions = [{
            "id": row.id,
            "doctor_id": row.doctor_id,
            "doctor_name": row.doctor.full_name,
            "body": row.body,
            "created_at": row.created_at.isoformat(),
        } for row in rows]
    patient_name = "Пациент (анонимно)" if case.is_anonymous else case.patient.full_name
    return {
        "id": case.id,
        "patient_id": case.patient_id if viewer.role in ("patient", "admin") else None,
        "patient_label": patient_name if viewer.role in ("patient", "admin") else "Анонимный пациент",
        "title": case.title,
        "specialty": case.specialty,
        "question": case.question,
        "status": case.status,
        "is_anonymous": case.is_anonymous,
        "share_with_verified_doctors": case.share_with_verified_doctors,
        "allow_ai_processing": case.allow_ai_processing,
        "allow_collaboration": case.allow_collaboration,
        "is_participant": is_member,
        "selected_answer_id": case.selected_answer_id,
        "created_at": case.created_at.isoformat(),
        "answers": [answer_dict(a) for a in answers],
        "attachments": [attachment_dict(a) for a in case.attachments],
        "messages": [message_dict(m, viewer) for m in messages],
        "internal_discussion": discussions,
    }


def get_case_or_404(db: Session, case_id: int):
    case = db.query(MedicalCase).options(
        joinedload(MedicalCase.patient),
        joinedload(MedicalCase.attachments),
    ).filter(MedicalCase.id == case_id).first()
    if not case:
        raise HTTPException(status_code=404, detail="Обращение не найдено")
    return case


def create_user(db: Session, email: str, full_name: str, password: str, role: str):
    user = User(email=email.lower().strip(), full_name=full_name, password_hash=hash_password(password), role=role)
    db.add(user)
    db.flush()
    if role == "patient":
        db.add(PatientProfile(user_id=user.id))
    return user


def seed_demo_data():
    if not settings.seed_demo_data:
        return
    db = next(get_db())
    try:
        if db.query(User).filter_by(email="admin@ordinatorskaya.local").first():
            if not db.query(AppSetting).filter_by(id=1).first():
                db.add(AppSetting(id=1, answer_reward_rub=Decimal(str(settings.default_answer_reward_rub))))
                db.commit()
            return
        admin = create_user(db, "admin@ordinatorskaya.local", "Администратор", "Demo12345!", "admin")
        patient = create_user(db, "patient@ordinatorskaya.local", "Тестовый пациент", "Demo12345!", "patient")
        doctor1 = create_user(db, "doctor@ordinatorskaya.local", "Иван Петров", "Demo12345!", "doctor")
        doctor2 = create_user(db, "doctor2@ordinatorskaya.local", "Анна Смирнова", "Demo12345!", "doctor")
        db.add(DoctorProfile(user_id=doctor1.id, specialty="Терапевт", qualification="Врач-терапевт. Демонстрационный профиль.", bio="Помогаю структурировать медицинскую информацию.", is_verified=True, followup_price_rub=Decimal("2500.00")))
        db.add(DoctorProfile(user_id=doctor2.id, specialty="Кардиолог", qualification="Врач-кардиолог. Демонстрационный профиль.", bio="Демонстрационный профиль специалиста.", is_verified=True, followup_price_rub=Decimal("3500.00")))
        db.add(AppSetting(id=1, answer_reward_rub=Decimal(str(settings.default_answer_reward_rub))))
        db.commit()
    finally:
        db.close()


@app.on_event("startup")
def startup():
    Path(settings.upload_dir).mkdir(parents=True, exist_ok=True)
    Base.metadata.create_all(bind=engine)
    seed_demo_data()


@app.get("/api/health")
def health():
    return {"status": "ok", "app": settings.app_name, "ai_configured": bool(settings.routerai_api_key)}


@app.post("/api/auth/register")
def register_patient(payload: RegisterPatientRequest, db: Session = Depends(get_db)):
    if db.query(User).filter(func.lower(User.email) == payload.email.lower()).first():
        raise HTTPException(status_code=409, detail="Пользователь с таким email уже существует")
    user = create_user(db, payload.email, payload.full_name, payload.password, "patient")
    db.commit()
    db.refresh(user)
    return {"access_token": create_access_token(user.id), "token_type": "bearer", "user": user_dict(user)}


@app.post("/api/auth/register-doctor")
def register_doctor(payload: RegisterDoctorRequest, db: Session = Depends(get_db)):
    if db.query(User).filter(func.lower(User.email) == payload.email.lower()).first():
        raise HTTPException(status_code=409, detail="Пользователь с таким email уже существует")
    user = create_user(db, payload.email, payload.full_name, payload.password, "doctor")
    db.add(DoctorProfile(user_id=user.id, specialty=payload.specialty, qualification=payload.qualification, bio=payload.bio, is_verified=False))
    db.commit()
    db.refresh(user)
    return {"access_token": create_access_token(user.id), "token_type": "bearer", "user": user_dict(user), "notice": "Профиль врача создан и ожидает проверки администратором."}


@app.post("/api/auth/login")
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    user = db.query(User).options(joinedload(User.doctor_profile)).filter(func.lower(User.email) == payload.email.lower()).first()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Неверный email или пароль")
    if not user.is_active:
        raise HTTPException(status_code=403, detail="Учётная запись деактивирована")
    return {"access_token": create_access_token(user.id), "token_type": "bearer", "user": user_dict(user)}


@app.get("/api/auth/me")
def me(user: User = Depends(current_user)):
    return user_dict(user)


@app.get("/api/cases/mine")
def my_cases(user: User = Depends(current_user), db: Session = Depends(get_db)):
    if user.role == "patient":
        cases = db.query(MedicalCase).filter_by(patient_id=user.id).order_by(MedicalCase.created_at.desc()).all()
    elif user.role == "doctor":
        ids1 = db.query(Answer.case_id).filter(Answer.doctor_id == user.id)
        ids2 = db.query(CaseParticipant.case_id).filter(CaseParticipant.doctor_id == user.id)
        cases = db.query(MedicalCase).filter(or_(MedicalCase.id.in_(ids1), MedicalCase.id.in_(ids2))).order_by(MedicalCase.created_at.desc()).all()
    else:
        cases = db.query(MedicalCase).order_by(MedicalCase.created_at.desc()).limit(100).all()
    return [{"id": c.id, "title": c.title, "specialty": c.specialty, "status": c.status, "created_at": c.created_at.isoformat(), "answers_count": len(c.answers)} for c in cases]


@app.post("/api/cases")
def create_case(payload: CreateCaseRequest, user: User = Depends(require_roles("patient")), db: Session = Depends(get_db)):
    if not payload.share_with_verified_doctors:
        raise HTTPException(status_code=400, detail="Для публикации обращения необходимо согласие на передачу обезличенного случая и выбранных документов верифицированным врачам.")
    case = MedicalCase(
        patient_id=user.id,
        title=payload.title.strip(),
        specialty=payload.specialty,
        question=payload.question.strip(),
        is_anonymous=payload.is_anonymous,
        share_with_verified_doctors=True,
        allow_ai_processing=payload.allow_ai_processing,
        allow_collaboration=payload.allow_collaboration,
        status="open",
    )
    if not case.title or not case.question:
        raise HTTPException(status_code=400, detail="Заполните тему и описание обращения")
    db.add(case)
    db.flush()
    db.add(Message(case_id=case.id, sender_id=user.id, sender_role="patient", sender_name=user.full_name, body=case.question))
    db.commit()
    db.refresh(case)
    return case_dict(db, case, user)


@app.get("/api/cases/open")
def open_cases(user: User = Depends(require_roles("doctor")), db: Session = Depends(get_db)):
    if not user.doctor_profile or not user.doctor_profile.is_verified:
        raise HTTPException(status_code=403, detail="Профиль врача ещё не прошёл проверку")
    cases = db.query(MedicalCase).filter_by(status="open", share_with_verified_doctors=True).order_by(MedicalCase.created_at.desc()).all()
    return [{
        "id": c.id,
        "title": c.title,
        "specialty": c.specialty,
        "question_preview": c.question[:260],
        "created_at": c.created_at.isoformat(),
        "answers_count": db.query(Answer).filter_by(case_id=c.id).count(),
        "participants_count": db.query(CaseParticipant).filter_by(case_id=c.id).count(),
        "allow_collaboration": c.allow_collaboration,
    } for c in cases]


@app.get("/api/cases/{case_id}")
def get_case(case_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    case = get_case_or_404(db, case_id)
    ensure_case_access(db, case, user)
    return case_dict(db, case, user)


@app.post("/api/cases/{case_id}/join")
def join_case(case_id: int, user: User = Depends(require_roles("doctor")), db: Session = Depends(get_db)):
    case = get_case_or_404(db, case_id)
    if not user.doctor_profile or not user.doctor_profile.is_verified:
        raise HTTPException(status_code=403, detail="Профиль врача не подтверждён")
    if case.status != "open" or not case.allow_collaboration:
        raise HTTPException(status_code=400, detail="Совместное обсуждение для этого обращения недоступно")
    exists = db.query(CaseParticipant).filter_by(case_id=case_id, doctor_id=user.id).first()
    if not exists:
        db.add(CaseParticipant(case_id=case_id, doctor_id=user.id))
        db.commit()
    return {"status": "joined", "message": "Вы подключены к совместному разбору случая"}


@app.post("/api/cases/{case_id}/discussion")
def add_discussion(case_id: int, payload: TextRequest, user: User = Depends(require_roles("doctor")), db: Session = Depends(get_db)):
    case = get_case_or_404(db, case_id)
    if case.status != "open" or not doctor_is_case_member(db, case_id, user.id):
        raise HTTPException(status_code=403, detail="Сначала подключитесь к совместному разбору")
    if not payload.body.strip():
        raise HTTPException(status_code=400, detail="Сообщение не может быть пустым")
    row = CaseDiscussion(case_id=case_id, doctor_id=user.id, body=payload.body.strip())
    db.add(row)
    db.commit()
    db.refresh(row)
    return {"id": row.id, "doctor_id": user.id, "doctor_name": user.full_name, "body": row.body, "created_at": row.created_at.isoformat()}


@app.post("/api/cases/{case_id}/answers")
def add_answer(case_id: int, payload: TextRequest, user: User = Depends(require_roles("doctor")), db: Session = Depends(get_db)):
    case = get_case_or_404(db, case_id)
    if not user.doctor_profile or not user.doctor_profile.is_verified:
        raise HTTPException(status_code=403, detail="Профиль врача не подтверждён")
    if case.status != "open":
        raise HTTPException(status_code=400, detail="Приём ответов по обращению завершён")
    if not payload.body.strip():
        raise HTTPException(status_code=400, detail="Ответ не может быть пустым")
    existing = db.query(Answer).filter_by(case_id=case_id, doctor_id=user.id).first()
    if existing:
        existing.body = payload.body.strip()
        db.commit()
        db.refresh(existing)
        return answer_dict(existing)
    answer = Answer(case_id=case_id, doctor_id=user.id, body=payload.body.strip())
    db.add(answer)
    participant = db.query(CaseParticipant).filter_by(case_id=case_id, doctor_id=user.id).first()
    if not participant:
        db.add(CaseParticipant(case_id=case_id, doctor_id=user.id))
    user.doctor_profile.answers_count += 1
    db.commit()
    db.refresh(answer)
    return answer_dict(answer)


@app.post("/api/cases/{case_id}/messages")
def add_message(case_id: int, payload: TextRequest, user: User = Depends(current_user), db: Session = Depends(get_db)):
    case = get_case_or_404(db, case_id)
    if case.status != "open":
        raise HTTPException(status_code=400, detail="Обсуждение обращения завершено. Для продолжения можно оформить отдельное сопровождение.")
    if user.role == "patient":
        if case.patient_id != user.id:
            raise HTTPException(status_code=403, detail="Нет доступа к обращению")
    elif user.role == "doctor":
        if not doctor_is_case_member(db, case_id, user.id):
            raise HTTPException(status_code=403, detail="Сначала подключитесь к обращению")
    else:
        raise HTTPException(status_code=403, detail="Администратор не участвует в чате пациента")
    if not payload.body.strip():
        raise HTTPException(status_code=400, detail="Сообщение не может быть пустым")
    message = Message(case_id=case_id, sender_id=user.id, sender_role=user.role, sender_name=user.full_name, body=payload.body.strip())
    db.add(message)
    db.commit()
    db.refresh(message)
    return message_dict(message, user)


@app.post("/api/cases/{case_id}/attachments")
async def upload_attachment(case_id: int, file: UploadFile = File(...), user: User = Depends(current_user), db: Session = Depends(get_db)):
    case = get_case_or_404(db, case_id)
    ensure_case_access(db, case, user)
    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in ALLOWED_EXTENSIONS:
        raise HTTPException(status_code=400, detail="Поддерживаются PDF, DOCX, XLSX, TXT, JPG и PNG")
    content = await file.read()
    max_bytes = settings.max_upload_mb * 1024 * 1024
    if len(content) > max_bytes:
        raise HTTPException(status_code=413, detail=f"Размер файла превышает {settings.max_upload_mb} МБ")
    stored_name = f"{uuid.uuid4().hex}{suffix}"
    upload_dir = Path(settings.upload_dir).resolve()
    upload_dir.mkdir(parents=True, exist_ok=True)
    path = upload_dir / stored_name
    path.write_bytes(content)
    extracted = extract_text(str(path), file.filename or stored_name)
    item = Attachment(case_id=case_id, uploaded_by=user.id, original_name=file.filename or stored_name, stored_name=stored_name, content_type=file.content_type or "application/octet-stream", size_bytes=len(content), extracted_text=extracted)
    db.add(item)
    db.commit()
    db.refresh(item)
    return attachment_dict(item)


@app.get("/api/attachments/{attachment_id}")
def download_attachment(attachment_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    item = db.query(Attachment).filter_by(id=attachment_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Файл не найден")
    case = get_case_or_404(db, item.case_id)
    ensure_case_access(db, case, user)
    path = Path(settings.upload_dir).resolve() / item.stored_name
    if not path.exists():
        raise HTTPException(status_code=404, detail="Файл отсутствует в хранилище")
    return FileResponse(path, filename=item.original_name, media_type=item.content_type)


@app.post("/api/cases/{case_id}/select-answer")
def select_answer(case_id: int, payload: SelectAnswerRequest, user: User = Depends(require_roles("patient")), db: Session = Depends(get_db)):
    case = get_case_or_404(db, case_id)
    if case.patient_id != user.id:
        raise HTTPException(status_code=403, detail="Это не ваше обращение")
    if case.status != "open" or case.selected_answer_id:
        raise HTTPException(status_code=400, detail="Лучший ответ уже выбран или обращение закрыто")
    answer = db.query(Answer).options(joinedload(Answer.doctor).joinedload(User.doctor_profile)).filter_by(id=payload.answer_id, case_id=case_id).first()
    if not answer:
        raise HTTPException(status_code=404, detail="Ответ не найден")
    if db.query(Rating).filter_by(case_id=case_id).first():
        raise HTTPException(status_code=409, detail="Оценка по этому обращению уже сохранена")
    setting = db.query(AppSetting).filter_by(id=1).first()
    reward = Decimal(str(setting.answer_reward_rub if setting else settings.default_answer_reward_rub))
    answer.is_selected = True
    answer.reward_rub = reward
    case.selected_answer_id = answer.id
    case.status = "selected"
    profile = answer.doctor.doctor_profile
    if profile:
        profile.rating_sum += payload.rating
        profile.rating_count += 1
        profile.balance_rub = Decimal(str(profile.balance_rub or 0)) + reward
    db.add(Rating(case_id=case_id, answer_id=answer.id, patient_id=user.id, doctor_id=answer.doctor_id, score=payload.rating, comment=payload.comment.strip()))
    if reward > 0:
        db.add(WalletTransaction(doctor_id=answer.doctor_id, case_id=case_id, amount_rub=reward, transaction_type="best_answer_reward", status="pending", description=f"Вознаграждение за лучший ответ по обращению №{case_id}"))
    db.commit()
    return {"status": "selected", "answer": answer_dict(answer), "reward_rub": float(reward), "message": "Ответ выбран. Рейтинг врача обновлён, вознаграждение начислено на внутренний баланс."}


@app.post("/api/cases/{case_id}/followups")
def request_followup(case_id: int, user: User = Depends(require_roles("patient")), db: Session = Depends(get_db)):
    case = get_case_or_404(db, case_id)
    if case.patient_id != user.id:
        raise HTTPException(status_code=403, detail="Это не ваше обращение")
    if not case.selected_answer_id:
        raise HTTPException(status_code=400, detail="Сначала выберите лучший ответ")
    answer = db.query(Answer).options(joinedload(Answer.doctor).joinedload(User.doctor_profile)).filter_by(id=case.selected_answer_id).first()
    profile = answer.doctor.doctor_profile if answer and answer.doctor else None
    if not profile or Decimal(str(profile.followup_price_rub or 0)) <= 0:
        raise HTTPException(status_code=400, detail="У врача пока не установлен тариф сопровождения")
    existing = db.query(FollowUp).filter_by(case_id=case_id, patient_id=user.id, doctor_id=answer.doctor_id).filter(FollowUp.status.in_(["requested", "awaiting_payment", "active"])).first()
    if existing:
        return {"id": existing.id, "status": existing.status, "amount_rub": float(existing.amount_rub), "doctor": doctor_public(answer.doctor)}
    row = FollowUp(case_id=case_id, patient_id=user.id, doctor_id=answer.doctor_id, amount_rub=profile.followup_price_rub, status="requested")
    db.add(row)
    db.commit()
    db.refresh(row)
    return {"id": row.id, "status": row.status, "amount_rub": float(row.amount_rub), "doctor": doctor_public(answer.doctor), "message": "Запрос отправлен врачу. После подтверждения можно будет перейти к оплате."}


@app.get("/api/followups/{followup_id}/messages")
def get_followup_messages(followup_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    row = db.query(FollowUp).filter_by(id=followup_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Сопровождение не найдено")
    ensure_followup_access(row, user)
    if row.status != "active":
        raise HTTPException(status_code=403, detail="Чат сопровождения станет доступен после подтверждения оплаты")
    messages = db.query(Message).filter_by(followup_id=followup_id).order_by(Message.created_at.asc()).all()
    return [message_dict(message, user) for message in messages]


@app.post("/api/followups/{followup_id}/messages")
def add_followup_message(followup_id: int, payload: TextRequest, user: User = Depends(current_user), db: Session = Depends(get_db)):
    row = db.query(FollowUp).filter_by(id=followup_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Сопровождение не найдено")
    ensure_followup_access(row, user)
    if row.status != "active":
        raise HTTPException(status_code=403, detail="Чат сопровождения станет доступен после подтверждения оплаты")
    if user.role not in ("patient", "doctor") or not payload.body.strip():
        raise HTTPException(status_code=400, detail="Некорректное сообщение")
    message = Message(case_id=row.case_id, followup_id=row.id, sender_id=user.id, sender_role=user.role, sender_name=user.full_name, body=payload.body.strip())
    db.add(message)
    db.commit()
    db.refresh(message)
    return message_dict(message, user)


@app.get("/api/followups/mine")
def my_followups(user: User = Depends(current_user), db: Session = Depends(get_db)):
    if user.role == "patient":
        rows = db.query(FollowUp).filter_by(patient_id=user.id).order_by(FollowUp.created_at.desc()).all()
    elif user.role == "doctor":
        rows = db.query(FollowUp).filter_by(doctor_id=user.id).order_by(FollowUp.created_at.desc()).all()
    else:
        rows = db.query(FollowUp).order_by(FollowUp.created_at.desc()).all()
    result = []
    for row in rows:
        patient = db.query(User).filter_by(id=row.patient_id).first()
        doctor = db.query(User).options(joinedload(User.doctor_profile)).filter_by(id=row.doctor_id).first()
        result.append({"id": row.id, "case_id": row.case_id, "patient_name": (patient.full_name if user.role in ("patient", "admin") else "Пациент") if patient else "", "doctor": doctor_public(doctor) if doctor else None, "amount_rub": float(row.amount_rub), "status": row.status, "created_at": row.created_at.isoformat()})
    return result


@app.patch("/api/followups/{followup_id}/status")
def update_followup_status(followup_id: int, payload: FollowUpStatusRequest, user: User = Depends(current_user), db: Session = Depends(get_db)):
    row = db.query(FollowUp).filter_by(id=followup_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Запрос на сопровождение не найден")
    ensure_followup_access(row, user)
    if user.role == "doctor":
        if row.doctor_id != user.id or payload.status not in ("awaiting_payment", "declined"):
            raise HTTPException(status_code=403, detail="Врач может подтвердить или отклонить запрос")
        row.status = payload.status
    elif user.role == "patient":
        if row.patient_id != user.id or payload.status != "cancelled" or row.status == "active":
            raise HTTPException(status_code=403, detail="Пациент может отменить только неактивный запрос")
        row.status = "cancelled"
    else:
        raise HTTPException(status_code=403, detail="Используйте административное подтверждение оплаты")
    db.commit()
    return {"id": row.id, "status": row.status}


@app.post("/api/admin/followups/{followup_id}/mark-paid")
def mark_followup_paid(followup_id: int, user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    row = db.query(FollowUp).filter_by(id=followup_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Запрос не найден")
    if row.status != "awaiting_payment":
        raise HTTPException(status_code=400, detail="Врач ещё не подтвердил запрос или он уже закрыт")
    row.status = "active"
    doctor_profile = db.query(DoctorProfile).filter_by(user_id=row.doctor_id).first()
    if doctor_profile:
        doctor_profile.balance_rub = Decimal(str(doctor_profile.balance_rub or 0)) + Decimal(str(row.amount_rub))
        db.add(WalletTransaction(
            doctor_id=row.doctor_id,
            case_id=row.case_id,
            amount_rub=row.amount_rub,
            transaction_type="followup_fee",
            status="pending",
            description=f"Оплата сопровождения №{row.id}",
        ))
    db.commit()
    return {"id": row.id, "status": row.status, "message": "Оплата отмечена вручную. Сопровождение активно."}


@app.get("/api/doctor/profile")
def doctor_profile(user: User = Depends(require_roles("doctor"))):
    return user_dict(user)["doctor_profile"]


@app.patch("/api/doctor/profile")
def update_doctor_profile(payload: DoctorProfileUpdate, user: User = Depends(require_roles("doctor")), db: Session = Depends(get_db)):
    profile = user.doctor_profile
    if not profile:
        raise HTTPException(status_code=404, detail="Профиль врача не найден")
    for field in ("specialty", "bio", "qualification"):
        value = getattr(payload, field)
        if value is not None:
            setattr(profile, field, value)
    if payload.followup_price_rub is not None:
        profile.followup_price_rub = Decimal(str(payload.followup_price_rub))
    db.commit()
    db.refresh(profile)
    return user_dict(user)["doctor_profile"]


@app.get("/api/doctor/wallet")
def doctor_wallet(user: User = Depends(require_roles("doctor")), db: Session = Depends(get_db)):
    profile = user.doctor_profile
    rows = db.query(WalletTransaction).filter_by(doctor_id=user.id).order_by(WalletTransaction.created_at.desc()).all()
    return {
        "balance_rub": float(profile.balance_rub or 0) if profile else 0,
        "transactions": [{"id": row.id, "case_id": row.case_id, "amount_rub": float(row.amount_rub), "type": row.transaction_type, "status": row.status, "description": row.description, "created_at": row.created_at.isoformat()} for row in rows],
        "payout_note": "В MVP это внутренний баланс и реестр начислений. Реальные выплаты и эквайринг пока не подключены.",
    }


@app.get("/api/admin/payouts")
def admin_payouts(user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    rows = db.query(WalletTransaction).order_by(WalletTransaction.created_at.desc()).all()
    result = []
    for row in rows:
        doctor = db.query(User).filter_by(id=row.doctor_id).first()
        result.append({
            "id": row.id,
            "doctor_id": row.doctor_id,
            "doctor_name": doctor.full_name if doctor else "Врач",
            "case_id": row.case_id,
            "amount_rub": float(row.amount_rub),
            "type": row.transaction_type,
            "status": row.status,
            "description": row.description,
            "created_at": row.created_at.isoformat(),
        })
    return result


@app.post("/api/admin/payouts/{transaction_id}/mark-paid")
def mark_payout_paid(transaction_id: int, user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    row = db.query(WalletTransaction).filter_by(id=transaction_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Начисление не найдено")
    if row.status != "paid":
        row.status = "paid"
        profile = db.query(DoctorProfile).filter_by(user_id=row.doctor_id).first()
        if profile:
            current_balance = Decimal(str(profile.balance_rub or 0))
            profile.balance_rub = max(Decimal("0.00"), current_balance - Decimal(str(row.amount_rub)))
        db.commit()
    return {"id": row.id, "status": row.status}


@app.get("/api/admin/summary")
def admin_summary(user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    return {
        "patients": db.query(User).filter_by(role="patient").count(),
        "doctors": db.query(User).filter_by(role="doctor").count(),
        "verified_doctors": db.query(DoctorProfile).filter_by(is_verified=True).count(),
        "open_cases": db.query(MedicalCase).filter_by(status="open").count(),
        "selected_cases": db.query(MedicalCase).filter_by(status="selected").count(),
        "followups": db.query(FollowUp).count(),
    }


@app.get("/api/admin/doctors")
def admin_doctors(user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    doctors = db.query(User).options(joinedload(User.doctor_profile)).filter_by(role="doctor").order_by(User.created_at.desc()).all()
    return [{**user_dict(doctor), "doctor_profile": user_dict(doctor).get("doctor_profile", {})} for doctor in doctors]


@app.patch("/api/admin/doctors/{doctor_id}/verify")
def verify_doctor(doctor_id: int, payload: VerifyDoctorRequest, user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    doctor = db.query(User).options(joinedload(User.doctor_profile)).filter_by(id=doctor_id, role="doctor").first()
    if not doctor or not doctor.doctor_profile:
        raise HTTPException(status_code=404, detail="Врач не найден")
    doctor.doctor_profile.is_verified = payload.verified
    db.commit()
    return user_dict(doctor)


@app.get("/api/admin/settings")
def get_admin_settings(user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    setting = db.query(AppSetting).filter_by(id=1).first()
    return {"answer_reward_rub": float(setting.answer_reward_rub if setting else settings.default_answer_reward_rub)}


@app.patch("/api/admin/settings")
def update_admin_settings(payload: SettingsUpdateRequest, user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    setting = db.query(AppSetting).filter_by(id=1).first()
    if not setting:
        setting = AppSetting(id=1, answer_reward_rub=Decimal(str(payload.answer_reward_rub)))
        db.add(setting)
    else:
        setting.answer_reward_rub = Decimal(str(payload.answer_reward_rub))
    db.commit()
    return {"answer_reward_rub": float(setting.answer_reward_rub)}


def collect_case_context(db: Session, case: MedicalCase) -> str:
    attachments = db.query(Attachment).filter_by(case_id=case.id).all()
    docs = []
    for item in attachments:
        if item.extracted_text:
            docs.append(f"Документ {item.original_name}:\n{item.extracted_text[:12000]}")
    messages = db.query(Message).filter(Message.case_id == case.id, Message.followup_id.is_(None)).order_by(Message.created_at.asc()).all()
    chat = "\n".join(f"{m.sender_role}: {m.body}" for m in messages[-30:])
    return f"Тема: {case.title}\nСпециальность: {case.specialty}\nОписание пациента: {case.question}\n\nПереписка:\n{chat}\n\nИзвлечённый текст документов:\n" + "\n\n".join(docs)


@app.post("/api/ai/cases/{case_id}/patient-helper")
async def patient_ai_helper(case_id: int, payload: PatientHelperRequest, user: User = Depends(require_roles("patient")), db: Session = Depends(get_db)):
    case = get_case_or_404(db, case_id)
    if case.patient_id != user.id:
        raise HTTPException(status_code=403, detail="Это не ваше обращение")
    if not case.allow_ai_processing:
        raise HTTPException(status_code=403, detail="Пациент не дал согласие на обработку материалов случая через ИИ")
    context = collect_case_context(db, case)
    system = (
        "Ты — организационный ИИ-помощник медицинской платформы. Не ставь диагноз, не назначай и не отменяй лечение, "
        "не интерпретируй результаты как окончательное медицинское заключение. Помоги пациенту структурировать историю, "
        "сформулировать вопросы врачу и понять, каких документов может не хватать. При признаках экстренного состояния "
        "посоветуй немедленно обратиться в местную экстренную медицинскую службу. Пиши по-русски, спокойно и кратко."
    )
    try:
        answer = await routerai_chat(system, f"Контекст обращения:\n{context}\n\nЗапрос пациента: {payload.question}", 900)
    except AIUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc))
    message = Message(case_id=case.id, sender_id=None, sender_role="ai", sender_name="ИИ-помощник", body=answer)
    db.add(message)
    db.commit()
    db.refresh(message)
    return {"message": message_dict(message)}


@app.post("/api/ai/cases/{case_id}/summary")
async def doctor_ai_summary(case_id: int, user: User = Depends(require_roles("doctor")), db: Session = Depends(get_db)):
    case = get_case_or_404(db, case_id)
    ensure_case_access(db, case, user)
    if not user.doctor_profile or not user.doctor_profile.is_verified:
        raise HTTPException(status_code=403, detail="Профиль врача не подтверждён")
    if not case.allow_ai_processing:
        raise HTTPException(status_code=403, detail="Пациент не дал согласие на обработку материалов случая через ИИ")
    context = collect_case_context(db, case)
    system = (
        "Ты — помощник врача, а не самостоятельный диагност. Подготовь структурированную сводку медицинского случая: "
        "1) хронология и факты, 2) что известно из документов, 3) противоречия и пробелы, 4) вопросы, которые врачу стоит уточнить. "
        "Не выдумывай факты и не назначай лечение. Отмечай неопределённость. Ответ на русском языке."
    )
    try:
        result = await routerai_chat(system, context, 1400)
    except AIUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc))
    return {"draft": result, "label": "ИИ-сводка для проверки врачом"}


@app.post("/api/ai/cases/{case_id}/draft-answer")
async def doctor_ai_draft(case_id: int, user: User = Depends(require_roles("doctor")), db: Session = Depends(get_db)):
    case = get_case_or_404(db, case_id)
    ensure_case_access(db, case, user)
    if not user.doctor_profile or not user.doctor_profile.is_verified:
        raise HTTPException(status_code=403, detail="Профиль врача не подтверждён")
    if not case.allow_ai_processing:
        raise HTTPException(status_code=403, detail="Пациент не дал согласие на обработку материалов случая через ИИ")
    context = collect_case_context(db, case)
    system = (
        "Ты готовишь ЧЕРНОВИК ответа врача пациенту. Не представляй себя врачом, не ставь окончательный диагноз и не "
        "назначай рецептурное лечение. Структурируй ответ: что можно сказать по предоставленным данным, какие ограничения "
        "есть у дистанционной оценки, какие вопросы и обследования врач может рассмотреть, когда нужна очная помощь. "
        "Не выдумывай факты и не добавляй неподтверждённые медицинские рекомендации. Врач обязан проверить и отредактировать черновик."
    )
    try:
        result = await routerai_chat(system, context, 1400)
    except AIUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc))
    return {"draft": result, "label": "Черновик. Не отправлен пациенту — требуется проверка врача."}
