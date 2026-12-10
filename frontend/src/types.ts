export type Role = 'patient' | 'doctor' | 'admin'

export interface DoctorProfile {
  specialty: string
  bio: string
  qualification: string
  is_verified: boolean
  rating_average: number
  rating_count: number
  answers_count: number
  followup_price_rub: number
  balance_rub: number
}

export interface User {
  id: number
  email: string
  full_name: string
  role: Role
  is_active: boolean
  doctor_profile?: DoctorProfile
}

export interface DoctorPublic {
  id: number
  full_name: string
  specialty: string
  qualification?: string
  bio?: string
  rating_average: number
  rating_count: number
  answers_count: number
  followup_price_rub: number
  is_verified: boolean
}

export interface Answer {
  id: number
  body: string
  is_selected: boolean
  reward_rub: number
  created_at: string
  doctor: DoctorPublic
}

export interface Attachment {
  id: number
  original_name: string
  content_type: string
  size_bytes: number
  created_at: string
}

export interface ChatMessage {
  id: number
  sender_id: number | null
  sender_role: string
  sender_name: string
  body: string
  followup_id?: number | null
  created_at: string
}

export interface DiscussionMessage {
  id: number
  doctor_id: number
  doctor_name: string
  body: string
  created_at: string
}

export interface MedicalCase {
  id: number
  patient_id?: number | null
  patient_label: string
  title: string
  specialty: string
  question: string
  status: string
  is_anonymous: boolean
  share_with_verified_doctors: boolean
  allow_ai_processing: boolean
  allow_collaboration: boolean
  is_participant: boolean
  selected_answer_id?: number | null
  created_at: string
  answers: Answer[]
  attachments: Attachment[]
  messages: ChatMessage[]
  internal_discussion: DiscussionMessage[]
}

export interface CaseListItem {
  id: number
  title: string
  specialty: string
  status: string
  created_at: string
  answers_count: number
  question_preview?: string
  participants_count?: number
  allow_collaboration?: boolean
}
