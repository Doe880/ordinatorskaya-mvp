from typing import Optional
from pydantic import BaseModel, ConfigDict, Field


class LoginRequest(BaseModel):
    email: str
    password: str


class RegisterPatientRequest(BaseModel):
    email: str
    full_name: str
    password: str = Field(min_length=8)


class RegisterDoctorRequest(BaseModel):
    email: str
    full_name: str
    password: str = Field(min_length=8)
    specialty: str
    qualification: str = ""
    bio: str = ""


class CreateCaseRequest(BaseModel):
    title: str
    specialty: str
    question: str
    share_with_verified_doctors: bool
    allow_ai_processing: bool = False
    allow_collaboration: bool = True
    is_anonymous: bool = True


class TextRequest(BaseModel):
    body: str


class SelectAnswerRequest(BaseModel):
    answer_id: int
    rating: int = Field(ge=1, le=5)
    comment: str = ""


class DoctorProfileUpdate(BaseModel):
    specialty: Optional[str] = None
    bio: Optional[str] = None
    qualification: Optional[str] = None
    followup_price_rub: Optional[float] = Field(default=None, ge=0)


class VerifyDoctorRequest(BaseModel):
    verified: bool


class SettingsUpdateRequest(BaseModel):
    answer_reward_rub: float = Field(ge=0)


class FollowUpStatusRequest(BaseModel):
    status: str


class PatientHelperRequest(BaseModel):
    question: str = "Помоги подготовить уточняющие вопросы к врачу."
