from datetime import datetime
from decimal import Decimal
from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, Numeric, String, Text, UniqueConstraint
from sqlalchemy.orm import relationship
from .db import Base


class User(Base):
    __tablename__ = "users"
    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(255), unique=True, nullable=False, index=True)
    full_name = Column(String(255), nullable=False)
    password_hash = Column(String(512), nullable=False)
    role = Column(String(30), nullable=False, default="patient")
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    doctor_profile = relationship("DoctorProfile", back_populates="user", uselist=False, cascade="all, delete-orphan")
    patient_profile = relationship("PatientProfile", back_populates="user", uselist=False, cascade="all, delete-orphan")


class DoctorProfile(Base):
    __tablename__ = "doctor_profiles"
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    specialty = Column(String(150), nullable=False, default="Не указана")
    bio = Column(Text, default="")
    qualification = Column(Text, default="")
    is_verified = Column(Boolean, default=False, nullable=False)
    rating_sum = Column(Integer, default=0, nullable=False)
    rating_count = Column(Integer, default=0, nullable=False)
    answers_count = Column(Integer, default=0, nullable=False)
    followup_price_rub = Column(Numeric(12, 2), default=Decimal("0.00"), nullable=False)
    balance_rub = Column(Numeric(12, 2), default=Decimal("0.00"), nullable=False)
    user = relationship("User", back_populates="doctor_profile")

    @property
    def rating_average(self):
        return round(self.rating_sum / self.rating_count, 2) if self.rating_count else 0


class PatientProfile(Base):
    __tablename__ = "patient_profiles"
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    birth_year = Column(Integer, nullable=True)
    sex = Column(String(30), nullable=True)
    medical_history = Column(Text, default="")
    medications = Column(Text, default="")
    allergies = Column(Text, default="")
    user = relationship("User", back_populates="patient_profile")


class MedicalCase(Base):
    __tablename__ = "medical_cases"
    id = Column(Integer, primary_key=True, index=True)
    patient_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(255), nullable=False)
    specialty = Column(String(150), nullable=False)
    question = Column(Text, nullable=False)
    status = Column(String(30), default="open", nullable=False, index=True)
    is_anonymous = Column(Boolean, default=True, nullable=False)
    share_with_verified_doctors = Column(Boolean, default=False, nullable=False)
    allow_ai_processing = Column(Boolean, default=False, nullable=False)
    allow_collaboration = Column(Boolean, default=True, nullable=False)
    selected_answer_id = Column(Integer, ForeignKey("answers.id", use_alter=True, name="fk_case_selected_answer"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
    patient = relationship("User", foreign_keys=[patient_id])
    attachments = relationship("Attachment", back_populates="case", cascade="all, delete-orphan")
    answers = relationship("Answer", back_populates="case", foreign_keys="Answer.case_id", cascade="all, delete-orphan")


class Attachment(Base):
    __tablename__ = "attachments"
    id = Column(Integer, primary_key=True, index=True)
    case_id = Column(Integer, ForeignKey("medical_cases.id", ondelete="CASCADE"), nullable=False, index=True)
    uploaded_by = Column(Integer, ForeignKey("users.id"), nullable=False)
    original_name = Column(String(255), nullable=False)
    stored_name = Column(String(255), nullable=False, unique=True)
    content_type = Column(String(150), default="application/octet-stream")
    size_bytes = Column(Integer, default=0)
    extracted_text = Column(Text, default="")
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    case = relationship("MedicalCase", back_populates="attachments")


class Answer(Base):
    __tablename__ = "answers"
    id = Column(Integer, primary_key=True, index=True)
    case_id = Column(Integer, ForeignKey("medical_cases.id", ondelete="CASCADE"), nullable=False, index=True)
    doctor_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    body = Column(Text, nullable=False)
    is_selected = Column(Boolean, default=False, nullable=False)
    reward_rub = Column(Numeric(12, 2), default=Decimal("0.00"), nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    case = relationship("MedicalCase", back_populates="answers", foreign_keys=[case_id])
    doctor = relationship("User", foreign_keys=[doctor_id])
    __table_args__ = (UniqueConstraint("case_id", "doctor_id", name="uq_answer_case_doctor"),)


class CaseParticipant(Base):
    __tablename__ = "case_participants"
    id = Column(Integer, primary_key=True)
    case_id = Column(Integer, ForeignKey("medical_cases.id", ondelete="CASCADE"), nullable=False)
    doctor_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    joined_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    __table_args__ = (UniqueConstraint("case_id", "doctor_id", name="uq_case_participant"),)


class CaseDiscussion(Base):
    __tablename__ = "case_discussions"
    id = Column(Integer, primary_key=True, index=True)
    case_id = Column(Integer, ForeignKey("medical_cases.id", ondelete="CASCADE"), nullable=False, index=True)
    doctor_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    body = Column(Text, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    doctor = relationship("User", foreign_keys=[doctor_id])


class FollowUp(Base):
    __tablename__ = "followups"
    id = Column(Integer, primary_key=True, index=True)
    case_id = Column(Integer, ForeignKey("medical_cases.id", ondelete="CASCADE"), nullable=False, index=True)
    patient_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    doctor_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    amount_rub = Column(Numeric(12, 2), nullable=False)
    status = Column(String(30), default="requested", nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)


class Message(Base):
    __tablename__ = "messages"
    id = Column(Integer, primary_key=True, index=True)
    case_id = Column(Integer, ForeignKey("medical_cases.id", ondelete="CASCADE"), nullable=False, index=True)
    followup_id = Column(Integer, ForeignKey("followups.id", ondelete="CASCADE"), nullable=True, index=True)
    sender_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    sender_role = Column(String(30), nullable=False)
    sender_name = Column(String(255), nullable=False)
    body = Column(Text, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)


class Rating(Base):
    __tablename__ = "ratings"
    id = Column(Integer, primary_key=True, index=True)
    case_id = Column(Integer, ForeignKey("medical_cases.id", ondelete="CASCADE"), nullable=False, unique=True)
    answer_id = Column(Integer, ForeignKey("answers.id", ondelete="CASCADE"), nullable=False)
    patient_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    doctor_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    score = Column(Integer, nullable=False)
    comment = Column(Text, default="")
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)


class WalletTransaction(Base):
    __tablename__ = "wallet_transactions"
    id = Column(Integer, primary_key=True, index=True)
    doctor_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    case_id = Column(Integer, ForeignKey("medical_cases.id", ondelete="SET NULL"), nullable=True)
    amount_rub = Column(Numeric(12, 2), nullable=False)
    transaction_type = Column(String(40), nullable=False, default="best_answer_reward")
    status = Column(String(30), nullable=False, default="pending")
    description = Column(String(255), nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)


class AppSetting(Base):
    __tablename__ = "app_settings"
    id = Column(Integer, primary_key=True, default=1)
    answer_reward_rub = Column(Numeric(12, 2), nullable=False, default=Decimal("1000.00"))
