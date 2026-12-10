import { FormEvent, ChangeEvent, ReactNode, useCallback, useEffect, useState } from 'react'
import {
  Activity, ArrowLeft, BadgeCheck, Banknote, Bot, BriefcaseMedical, CheckCircle2,
  ChevronRight, ClipboardList, FileText, HeartPulse, HelpCircle, LayoutDashboard,
  LogOut, MessageCircle, Plus, Search, Send, Settings, ShieldCheck, Sparkles,
  Stethoscope, Upload, Users, Wallet, X,
} from 'lucide-react'
import { api, downloadAttachment, getToken, setToken } from './api'
import type { Answer, CaseListItem, ChatMessage, DoctorProfile, MedicalCase, User } from './types'

const specialties = [
  'Терапевт', 'Кардиолог', 'Невролог', 'Эндокринолог', 'Гинеколог', 'Уролог-андролог',
  'Гастроэнтеролог', 'Дерматолог', 'Онколог', 'Хирург', 'Репродуктолог', 'Другая специальность',
]

function money(value: number) {
  return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(value || 0) + ' ₽'
}

function date(value: string) {
  return new Date(value).toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
}

function statusLabel(status: string) {
  const map: Record<string, string> = {
    open: 'Открыто для ответов', selected: 'Лучший ответ выбран', requested: 'Ожидает врача',
    awaiting_payment: 'Ожидает оплаты', active: 'Сопровождение активно', declined: 'Отклонено',
    cancelled: 'Отменено', paid: 'Выплачено', pending: 'Ожидает выплаты',
  }
  return map[status] || status
}

function App() {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const [page, setPage] = useState<'home' | 'case' | 'wallet' | 'profile'>('home')
  const [caseId, setCaseId] = useState<number | null>(null)
  const [toast, setToast] = useState('')

  const notify = useCallback((message: string) => {
    setToast(message)
    window.setTimeout(() => setToast(''), 4200)
  }, [])

  useEffect(() => {
    const token = getToken()
    if (!token) { setLoading(false); return }
    api<User>('/auth/me').then(setUser).catch(() => { setToken(null); setUser(null) }).finally(() => setLoading(false))
  }, [])

  const logout = () => {
    setToken(null)
    setUser(null)
    setPage('home')
    setCaseId(null)
  }

  const openCase = (id: number) => {
    setCaseId(id)
    setPage('case')
  }

  if (loading) return <div className="loading-screen"><div className="spinner" />Загружаем «Ординаторскую»…</div>
  if (!user) return <LoginPage onLogin={setUser} notify={notify} />

  const pageTitle = page === 'case' ? 'Медицинский случай' : page === 'wallet' ? 'Начисления и выплаты' : page === 'profile' ? 'Профиль врача' : user.role === 'patient' ? 'Мои обращения' : user.role === 'doctor' ? 'Рабочий стол врача' : 'Панель администратора'

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark"><HeartPulse size={22} /></div><div><strong>Ординаторская</strong><span>второе мнение</span></div></div>
        <div className="workspace-label">РАБОЧЕЕ ПРОСТРАНСТВО</div>
        <nav className="side-nav">
          <button className={page === 'home' ? 'nav-item active' : 'nav-item'} onClick={() => setPage('home')}><LayoutDashboard size={18} />Обзор</button>
          {user.role === 'doctor' && <>
            <button className={page === 'wallet' ? 'nav-item active' : 'nav-item'} onClick={() => setPage('wallet')}><Wallet size={18} />Начисления</button>
            <button className={page === 'profile' ? 'nav-item active' : 'nav-item'} onClick={() => setPage('profile')}><Settings size={18} />Мой профиль</button>
          </>}
          {user.role === 'patient' && <div className="nav-hint"><ShieldCheck size={16} /><span>Ваши обращения доступны только вам и врачам, которым открыт доступ к случаю.</span></div>}
        </nav>
        <div className="sidebar-bottom">
          <div className="user-mini"><div className="avatar">{user.full_name.slice(0, 1).toUpperCase()}</div><div className="user-mini-copy"><strong>{user.full_name}</strong><span>{user.role === 'patient' ? 'Пациент' : user.role === 'doctor' ? user.doctor_profile?.specialty || 'Врач' : 'Администратор'}</span></div></div>
          <button className="logout-button" onClick={logout}><LogOut size={17} />Выйти</button>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="mobile-brand"><div className="brand-mark"><HeartPulse size={20} /></div><strong>Ординаторская</strong></div>
          <div className="breadcrumbs">Платформа <ChevronRight size={14} /> <span>{pageTitle}</span></div>
          <div className="topbar-right"><span className="secure-label"><ShieldCheck size={15} />Защищённая среда MVP</span><div className="avatar small">{user.full_name.slice(0, 1).toUpperCase()}</div></div>
        </header>
        <div className="page-content">
          {page === 'home' && user.role === 'patient' && <PatientDashboard user={user} onOpenCase={openCase} notify={notify} />}
          {page === 'home' && user.role === 'doctor' && <DoctorDashboard user={user} onOpenCase={openCase} notify={notify} />}
          {page === 'home' && user.role === 'admin' && <AdminDashboard notify={notify} />}
          {page === 'case' && caseId !== null && <CaseDetail key={`${user.id}-${caseId}`} user={user} caseId={caseId} onBack={() => setPage('home')} notify={notify} />}
          {page === 'wallet' && user.role === 'doctor' && <DoctorWallet />}
          {page === 'profile' && user.role === 'doctor' && <DoctorProfilePage user={user} onUpdated={setUser} notify={notify} />}
        </div>
      </main>
      {toast && <div className="toast"><CheckCircle2 size={17} />{toast}<button onClick={() => setToast('')}><X size={15} /></button></div>}
    </div>
  )
}

function LoginPage({ onLogin, notify }: { onLogin: (user: User) => void; notify: (message: string) => void }) {
  const [email, setEmail] = useState('patient@ordinatorskaya.local')
  const [password, setPassword] = useState('Demo12345!')
  const [busy, setBusy] = useState(false)
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [registerRole, setRegisterRole] = useState<'patient' | 'doctor'>('patient')
  const [doctorSpecialty, setDoctorSpecialty] = useState('Терапевт')
  const [doctorQualification, setDoctorQualification] = useState('')
  const [doctorBio, setDoctorBio] = useState('')
  const [name, setName] = useState('')
  const [error, setError] = useState('')

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true); setError('')
    try {
      if (mode === 'register') {
        const endpoint = registerRole === 'doctor' ? '/auth/register-doctor' : '/auth/register'
        const payload = registerRole === 'doctor'
          ? { email, full_name: name, password, specialty: doctorSpecialty, qualification: doctorQualification, bio: doctorBio }
          : { email, full_name: name, password }
        const result = await api<{ access_token: string; user: User; notice?: string }>(endpoint, { method: 'POST', body: JSON.stringify(payload) })
        setToken(result.access_token); onLogin(result.user)
        if (result.notice) notify(result.notice)
      } else {
        const result = await api<{ access_token: string; user: User }>('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) })
        setToken(result.access_token); onLogin(result.user)
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'Не удалось выполнить вход') }
    finally { setBusy(false) }
  }

  const demo = (role: 'patient' | 'doctor' | 'admin') => {
    const accounts = {
      patient: 'patient@ordinatorskaya.local',
      doctor: 'doctor@ordinatorskaya.local',
      admin: 'admin@ordinatorskaya.local',
    }
    setMode('login'); setEmail(accounts[role]); setPassword('Demo12345!')
  }

  return (
    <div className="login-screen">
      <div className="login-visual">
        <div className="login-brand"><div className="brand-mark"><HeartPulse size={24} /></div><strong>Ординаторская</strong></div>
        <div className="login-message"><span className="eyebrow light">МЕДИЦИНСКАЯ ПЛАТФОРМА</span><h1>Когда важно<br />услышать ещё<br /><em>одно мнение.</em></h1><p>Пациент задаёт вопрос. Врачи предлагают свои решения. Вы выбираете специалиста, которому доверяете.</p>
          <div className="login-feature"><div><Users size={19} /></div><span><b>Сообщество врачей</b><small>Совместный разбор сложных случаев</small></span></div>
          <div className="login-feature"><div><Sparkles size={19} /></div><span><b>ИИ-помощник</b><small>Структурирование истории и документов</small></span></div>
        </div>
        <div className="login-footer">Демонстрационная локальная версия · MVP 0.1</div>
      </div>
      <div className="login-form-area">
        <form className="login-card" onSubmit={submit}>
          <span className="eyebrow">ДОБРО ПОЖАЛОВАТЬ</span>
          <h2>{mode === 'login' ? 'Войти в систему' : 'Создать аккаунт'}</h2>
          <p className="muted">{mode === 'login' ? 'Введите данные своей учётной записи.' : 'Регистрация пациента. Для врачей предусмотрена отдельная проверка профиля.'}</p>
          {mode === 'register' && <>
            <label>Ваше имя<input value={name} onChange={e => setName(e.target.value)} placeholder="Имя и фамилия" required /></label>
            <label>Тип аккаунта<select value={registerRole} onChange={e => setRegisterRole(e.target.value as 'patient' | 'doctor')}><option value="patient">Пациент</option><option value="doctor">Врач</option></select></label>
            {registerRole === 'doctor' && <>
              <label>Медицинская специальность<select value={doctorSpecialty} onChange={e => setDoctorSpecialty(e.target.value)}>{specialties.map(s => <option key={s}>{s}</option>)}</select></label>
              <label>Квалификация<textarea value={doctorQualification} onChange={e => setDoctorQualification(e.target.value)} rows={2} placeholder="Образование, категория, стаж…" /></label>
              <label>О себе<textarea value={doctorBio} onChange={e => setDoctorBio(e.target.value)} rows={2} placeholder="Профессиональные интересы…" /></label>
            </>}
          </>}
          <label>Email<input type="email" value={email} onChange={e => setEmail(e.target.value)} required /></label>
          <label>Пароль<input type="password" value={password} onChange={e => setPassword(e.target.value)} required minLength={8} /></label>
          {error && <div className="error-box">{error}</div>}
          <button className="button primary full" disabled={busy}>{busy ? 'Подождите…' : mode === 'login' ? 'Войти' : 'Зарегистрироваться'}<ChevronRight size={17} /></button>
          <button type="button" className="link-button" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setRegisterRole('patient'); setError('') }}>{mode === 'login' ? 'Создать аккаунт пациента' : 'Уже есть аккаунт? Войти'}</button>
          {mode === 'login' && <button type="button" className="link-button doctor-register-link" onClick={() => { setMode('register'); setRegisterRole('doctor'); setError('') }}>Зарегистрироваться как врач</button>}
          <div className="demo-access"><div className="demo-title">ДЕМО-ДОСТУП</div><div className="demo-buttons"><button type="button" onClick={() => demo('patient')}>Пациент</button><button type="button" onClick={() => demo('doctor')}>Врач</button><button type="button" onClick={() => demo('admin')}>Админ</button></div><small>Пароль для всех демо-аккаунтов: Demo12345!</small></div>
        </form>
      </div>
    </div>
  )
}

function PatientDashboard({ user, onOpenCase, notify }: { user: User; onOpenCase: (id: number) => void; notify: (message: string) => void }) {
  const [cases, setCases] = useState<CaseListItem[]>([])
  const [showCreate, setShowCreate] = useState(false)
  const [title, setTitle] = useState('')
  const [specialty, setSpecialty] = useState('Терапевт')
  const [question, setQuestion] = useState('')
  const [consent, setConsent] = useState(false)
  const [aiConsent, setAiConsent] = useState(false)
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => api<CaseListItem[]>('/cases/mine').then(setCases).catch(e => notify(e.message)), [notify])
  useEffect(() => { load() }, [load])

  const create = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true)
    try {
      const created = await api<MedicalCase>('/cases', { method: 'POST', body: JSON.stringify({ title, specialty, question, share_with_verified_doctors: consent, allow_ai_processing: aiConsent, allow_collaboration: true, is_anonymous: true }) })
      notify('Обращение опубликовано. Врачи могут отвечать на него.')
      onOpenCase(created.id)
    } catch (e) { notify(e instanceof Error ? e.message : 'Ошибка создания обращения') }
    finally { setBusy(false) }
  }

  return <>
    <div className="welcome-row"><div><span className="eyebrow">ЛИЧНЫЙ КАБИНЕТ</span><h1>Здравствуйте, {user.full_name.split(' ')[0]}</h1><p className="muted">Опишите ситуацию и получите независимые мнения врачей.</p></div><button className="button primary" onClick={() => setShowCreate(!showCreate)}><Plus size={18} />Новое обращение</button></div>
    <div className="patient-steps"><div className="step-icon"><MessageCircle size={20} /></div><div><b>Как работает второе мнение</b><p>Опубликуйте вопрос → получите ответы врачей → выберите лучший → при необходимости продолжите общение с выбранным специалистом.</p></div><div className="steps-arrow">3 шага</div></div>
    {showCreate && <form className="panel create-panel" onSubmit={create}>
      <div className="panel-heading"><div><h2>Новое медицинское обращение</h2><p>Ваш вопрос увидят верифицированные врачи выбранной специальности и другие специалисты, если они подключатся к разбору.</p></div><button type="button" className="icon-button" onClick={() => setShowCreate(false)}><X size={18} /></button></div>
      <div className="form-grid"><label className="span-2">Краткая тема обращения<input value={title} onChange={e => setTitle(e.target.value)} placeholder="Например: Неясный диагноз и отсутствие эффекта от лечения" required /></label>
        <label>Специальность<select value={specialty} onChange={e => setSpecialty(e.target.value)}>{specialties.map(s => <option key={s}>{s}</option>)}</select></label>
        <label className="span-2">Опишите ситуацию<textarea value={question} onChange={e => setQuestion(e.target.value)} rows={5} placeholder="Когда появились симптомы, какие обследования проходили, какое лечение назначалось и что вызывает вопросы…" required /></label>
      </div>
      <label className="check-row"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} /><span>Согласен(на) на публикацию обезличенного обращения и передачу выбранных документов верифицированным врачам для получения ответов. Не указывайте ФИО, адреса и другие лишние идентификаторы.</span></label>
      <label className="check-row"><input type="checkbox" checked={aiConsent} onChange={e => setAiConsent(e.target.checked)} /><span>Дополнительно разрешаю передавать обезличенный текст обращения и извлечённый текст документов в RouterAI для работы ИИ-помощника. Это необязательно; ИИ не ставит диагноз и не назначает лечение.</span></label>
      <div className="form-actions"><span className="muted tiny">Документы можно приложить после создания обращения.</span><button className="button primary" disabled={busy || !consent}>{busy ? 'Публикуем…' : 'Опубликовать вопрос'}<Send size={16} /></button></div>
    </form>}
    <div className="section-heading"><div><h2>Мои обращения</h2><p>История вопросов и полученных ответов</p></div><span className="count-pill">{cases.length}</span></div>
    {cases.length === 0 ? <EmptyState icon={<ClipboardList size={23} />} title="Пока нет обращений" text="Создайте первое обращение, чтобы получить независимое мнение врача." action={<button className="button secondary" onClick={() => setShowCreate(true)}><Plus size={16} />Создать обращение</button>} /> : <div className="case-grid">{cases.map(item => <button className="case-card" key={item.id} onClick={() => onOpenCase(item.id)}><div className="case-card-top"><span className={`status-chip ${item.status}`}>{statusLabel(item.status)}</span><span className="case-number">№{item.id}</span></div><h3>{item.title}</h3><div className="case-specialty">{item.specialty}</div><div className="case-card-bottom"><span><MessageCircle size={15} />{item.answers_count} ответов</span><span>{date(item.created_at)}</span><ChevronRight size={17} /></div></button>)}</div>}
    <div className="disclaimer-line"><ShieldCheck size={16} />Сервис помогает получить дополнительное мнение. Диагноз и тактика лечения определяются врачом после оценки всей необходимой информации.</div>
  </>
}

function DoctorDashboard({ user, onOpenCase, notify }: { user: User; onOpenCase: (id: number) => void; notify: (message: string) => void }) {
  const [openCases, setOpenCases] = useState<CaseListItem[]>([])
  const [myCases, setMyCases] = useState<CaseListItem[]>([])
  const [tab, setTab] = useState<'open' | 'mine'>('open')
  const [query, setQuery] = useState('')
  const verified = user.doctor_profile?.is_verified

  const load = useCallback(async () => {
    try {
      const [open, mine] = await Promise.all([
        verified ? api<any[]>('/cases/open') : Promise.resolve([]),
        api<CaseListItem[]>('/cases/mine'),
      ])
      setOpenCases(open)
      setMyCases(mine)
    } catch (e) { notify(e instanceof Error ? e.message : 'Не удалось загрузить обращения') }
  }, [notify, verified])
  useEffect(() => { load() }, [load])

  const visible = (tab === 'open' ? openCases : myCases).filter(c => `${c.title} ${c.specialty} ${c.question_preview || ''}`.toLowerCase().includes(query.toLowerCase()))
  return <>
    <div className="welcome-row"><div><span className="eyebrow">КАБИНЕТ СПЕЦИАЛИСТА</span><h1>Добрый день, {user.full_name.split(' ')[0]}</h1><p className="muted">Изучайте обращения, отвечайте пациентам и подключайте коллег к сложным случаям.</p></div><div className="doctor-rating"><div className="rating-star">★</div><div><strong>{user.doctor_profile?.rating_average?.toFixed(1) || '—'}</strong><span>{user.doctor_profile?.rating_count || 0} оценок пациентов</span></div></div></div>
    {!verified && <div className="warning-banner"><ShieldCheck size={20} /><div><b>Профиль ожидает проверки</b><p>После подтверждения квалификации администратором вы сможете видеть опубликованные обращения и отвечать пациентам.</p></div></div>}
    <div className="metric-row"><Metric icon={<MessageCircle />} label="Открытые обращения" value={String(openCases.length)} /><Metric icon={<ClipboardList />} label="Мои случаи" value={String(myCases.length)} /><Metric icon={<Wallet />} label="Баланс" value={money(user.doctor_profile?.balance_rub || 0)} /></div>
    <div className="section-heading"><div><h2>Медицинские обращения</h2><p>Выберите случай, чтобы изучить материалы и предложить своё мнение.</p></div><div className="search-box"><Search size={16} /><input placeholder="Поиск по обращениям" value={query} onChange={e => setQuery(e.target.value)} /></div></div>
    <div className="tabs"><button className={tab === 'open' ? 'tab active' : 'tab'} onClick={() => setTab('open')}>Новые обращения <span>{openCases.length}</span></button><button className={tab === 'mine' ? 'tab active' : 'tab'} onClick={() => setTab('mine')}>Мои случаи <span>{myCases.length}</span></button></div>
    {visible.length === 0 ? <EmptyState icon={<BriefcaseMedical size={23} />} title={tab === 'open' ? 'Новых обращений пока нет' : 'Вы ещё не подключались к случаям'} text="Новые опубликованные вопросы появятся здесь." /> : <div className="doctor-case-list">{visible.map(c => <button className="doctor-case-row" key={c.id} onClick={() => onOpenCase(c.id)}><div className="specialty-icon"><Stethoscope size={20} /></div><div className="doctor-case-copy"><div className="row-title"><h3>{c.title}</h3><span className="status-chip open">{c.specialty}</span></div><p>{c.question_preview || `Статус: ${statusLabel(c.status)}`}</p><div className="case-meta"><span>№{c.id}</span><span>{date(c.created_at)}</span><span><MessageCircle size={14} />{c.answers_count} ответов</span>{c.participants_count !== undefined && <span><Users size={14} />{c.participants_count} врачей в разборе</span>}</div></div><ChevronRight className="row-chevron" size={19} /></button>)}</div>}
  </>
}

function CaseDetail({ user, caseId, onBack, notify }: { user: User; caseId: number; onBack: () => void; notify: (message: string) => void }) {
  const [data, setData] = useState<MedicalCase | null>(null)
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState('')
  const [answer, setAnswer] = useState('')
  const [discussion, setDiscussion] = useState('')
  const [rating, setRating] = useState('5')
  const [ratingComment, setRatingComment] = useState('')
  const [aiText, setAiText] = useState('')
  const [aiBusy, setAiBusy] = useState(false)
  const [busy, setBusy] = useState(false)
  const [followup, setFollowup] = useState<any>(null)
  const [followupMessages, setFollowupMessages] = useState<ChatMessage[]>([])
  const [followupMessage, setFollowupMessage] = useState('')
  const [helperQuestion, setHelperQuestion] = useState('')

  const load = useCallback(async () => {
    try {
      const result = await api<MedicalCase>(`/cases/${caseId}`)
      setData(result)
      const allFollowups = await api<any[]>('/followups/mine')
      const currentFollowup = allFollowups.find(item => item.case_id === caseId)
      setFollowup(currentFollowup || null)
      if (currentFollowup?.status === 'active') {
        const messages = await api<ChatMessage[]>(`/followups/${currentFollowup.id}/messages`)
        setFollowupMessages(messages)
      } else {
        setFollowupMessages([])
      }
    }
    catch (e) { notify(e instanceof Error ? e.message : 'Не удалось загрузить обращение') }
    finally { setLoading(false) }
  }, [caseId, notify])

  useEffect(() => {
    load()
    const timer = window.setInterval(load, 6000)
    return () => window.clearInterval(timer)
  }, [load])

  const sendMessage = async (event: FormEvent) => {
    event.preventDefault(); if (!message.trim()) return
    setBusy(true)
    try { await api(`/cases/${caseId}/messages`, { method: 'POST', body: JSON.stringify({ body: message }) }); setMessage(''); await load() }
    catch (e) { notify(e instanceof Error ? e.message : 'Не удалось отправить сообщение') }
    finally { setBusy(false) }
  }

  const submitAnswer = async (event: FormEvent) => {
    event.preventDefault(); if (!answer.trim()) return
    setBusy(true)
    try { await api(`/cases/${caseId}/answers`, { method: 'POST', body: JSON.stringify({ body: answer }) }); setAnswer(''); notify('Ваш ответ опубликован для пациента'); await load() }
    catch (e) { notify(e instanceof Error ? e.message : 'Не удалось опубликовать ответ') }
    finally { setBusy(false) }
  }

  const join = async () => {
    try { await api(`/cases/${caseId}/join`, { method: 'POST' }); notify('Вы подключились к совместному разбору'); await load() }
    catch (e) { notify(e instanceof Error ? e.message : 'Не удалось подключиться') }
  }

  const sendDiscussion = async (event: FormEvent) => {
    event.preventDefault(); if (!discussion.trim()) return
    try { await api(`/cases/${caseId}/discussion`, { method: 'POST', body: JSON.stringify({ body: discussion }) }); setDiscussion(''); await load() }
    catch (e) { notify(e instanceof Error ? e.message : 'Не удалось отправить комментарий') }
  }

  const chooseAnswer = async (item: Answer) => {
    try {
      const result = await api<any>(`/cases/${caseId}/select-answer`, { method: 'POST', body: JSON.stringify({ answer_id: item.id, rating: Number(rating), comment: ratingComment }) })
      notify(`Ответ выбран. Врачу начислено ${money(result.reward_rub)}.`)
      await load()
    } catch (e) { notify(e instanceof Error ? e.message : 'Не удалось выбрать ответ') }
  }

  const requestFollowup = async () => {
    try { const result = await api<any>(`/cases/${caseId}/followups`, { method: 'POST' }); setFollowup(result); notify('Запрос на сопровождение отправлен врачу'); await load() }
    catch (e) { notify(e instanceof Error ? e.message : 'Не удалось создать запрос') }
  }

  const updateFollowup = async (status: 'awaiting_payment' | 'declined' | 'cancelled') => {
    if (!followup) return
    try {
      await api(`/followups/${followup.id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) })
      notify(status === 'awaiting_payment' ? 'Запрос на сопровождение подтверждён' : status === 'declined' ? 'Запрос отклонён' : 'Запрос отменён')
      await load()
    } catch (e) { notify(e instanceof Error ? e.message : 'Не удалось изменить статус сопровождения') }
  }

  const sendFollowupMessage = async (event: FormEvent) => {
    event.preventDefault()
    if (!followup || !followupMessage.trim()) return
    try {
      await api(`/followups/${followup.id}/messages`, { method: 'POST', body: JSON.stringify({ body: followupMessage }) })
      setFollowupMessage('')
      const messages = await api<ChatMessage[]>(`/followups/${followup.id}/messages`)
      setFollowupMessages(messages)
    } catch (e) { notify(e instanceof Error ? e.message : 'Не удалось отправить сообщение') }
  }

  const runAI = async (kind: 'summary' | 'draft-answer' | 'patient-helper') => {
    setAiBusy(true); setAiText('')
    try {
      const result = kind === 'patient-helper'
        ? await api<any>(`/ai/cases/${caseId}/patient-helper`, { method: 'POST', body: JSON.stringify({ question: helperQuestion || 'Помоги подготовить уточняющие вопросы к врачу.' }) })
        : await api<any>(`/ai/cases/${caseId}/${kind}`, { method: 'POST' })
      if (kind === 'patient-helper') { notify('ИИ-помощник ответил в чате'); await load() }
      else if (kind === 'draft-answer') { setAnswer(result.draft); setAiText(`${result.label}\n\nЧерновик помещён в поле ответа. Проверьте и отредактируйте его перед публикацией.`) }
      else setAiText(`${result.label}\n\n${result.draft}`)
    } catch (e) { notify(e instanceof Error ? e.message : 'Ошибка ИИ') }
    finally { setAiBusy(false) }
  }

  const uploadFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || [])
    for (const file of files) {
      const form = new FormData(); form.append('file', file)
      try { await api(`/cases/${caseId}/attachments`, { method: 'POST', body: form }) }
      catch (e) { notify(e instanceof Error ? e.message : `Не удалось загрузить ${file.name}`) }
    }
    event.target.value = ''
    await load()
    notify('Загрузка документов завершена')
  }

  if (loading && !data) return <div className="loading-inline"><div className="spinner" />Загружаем медицинский случай…</div>
  if (!data) return <EmptyState icon={<HelpCircle size={24} />} title="Обращение недоступно" text="Возможно, оно удалено или у вас нет прав доступа." action={<button className="button secondary" onClick={onBack}>Вернуться</button>} />

  const ownAnswer = data.answers.find(a => a.doctor.id === user.id)
  const selectedAnswer = data.answers.find(a => a.id === data.selected_answer_id)
  const selectedDoctor = selectedAnswer?.doctor
  const isPatientOwner = user.role === 'patient'
  const canAnswer = user.role === 'doctor' && data.status === 'open'

  return <>
    <div className="case-detail-head"><button className="back-button" onClick={onBack}><ArrowLeft size={17} />К обращениям</button><div className="case-detail-title"><div><span className="eyebrow">ОБРАЩЕНИЕ №{data.id} · {data.specialty.toUpperCase()}</span><h1>{data.title}</h1><div className="case-subtitle"><span className={`status-chip ${data.status}`}>{statusLabel(data.status)}</span><span>Создано {date(data.created_at)}</span><span>{data.patient_label}</span></div></div></div></div>
    <div className="case-layout">
      <div className="case-main-column">
        <section className="panel case-description"><div className="panel-heading"><div><h2>Описание ситуации</h2><p>Исходный вопрос пациента</p></div><span className="case-open-tag"><Activity size={15} />{data.status === 'open' ? 'Приём ответов открыт' : 'Приём ответов завершён'}</span></div><p className="question-text">{data.question}</p></section>

        <section className="panel"><div className="panel-heading"><div><h2>Медицинские документы</h2><p>Анализы, заключения и результаты обследований</p></div>{(isPatientOwner || user.role === 'doctor' && (data.is_participant || data.status === 'open')) && <label className="button secondary small-button"><Upload size={15} />Загрузить<input type="file" multiple accept=".pdf,.docx,.xlsx,.txt,.png,.jpg,.jpeg" onChange={uploadFiles} hidden /></label>}</div>
          {data.attachments.length === 0 ? <div className="empty-docs"><FileText size={22} /><span>Документы ещё не приложены</span></div> : <div className="attachment-list">{data.attachments.map(file => <div className="attachment-row" key={file.id}><div className="file-icon"><FileText size={18} /></div><div className="attachment-copy"><b>{file.original_name}</b><span>{(file.size_bytes / 1024).toFixed(0)} КБ</span></div><button className="text-action" onClick={() => downloadAttachment(file.id, file.original_name).catch(e => notify(e.message))}>Скачать</button></div>)}</div>}
        </section>

        <section className="panel answers-panel"><div className="panel-heading"><div><h2>Ответы врачей</h2><p>Независимые мнения специалистов по вашему случаю</p></div><span className="count-pill">{data.answers.length}</span></div>
          {data.answers.length === 0 ? <div className="empty-docs"><MessageCircle size={22} /><span>Ответов пока нет. Врачи увидят обращение в общей ленте.</span></div> : <div className="answer-list">{data.answers.map(item => <AnswerCard key={item.id} answer={item} isSelected={data.selected_answer_id === item.id} isPatient={isPatientOwner} isOpen={data.status === 'open'} rating={rating} setRating={setRating} ratingComment={ratingComment} setRatingComment={setRatingComment} onChoose={() => chooseAnswer(item)} />)}</div>}
        </section>

        {canAnswer && <form className="panel answer-editor" onSubmit={submitAnswer}><div className="panel-heading"><div><h2>{ownAnswer ? 'Изменить свой ответ' : 'Ваш ответ пациенту'}</h2><p>Ответ должен быть понятным, аргументированным и учитывать ограничения дистанционной оценки.</p></div><span className="doctor-only-label"><Stethoscope size={14} />Врач</span></div><textarea value={answer || ownAnswer?.body || ''} onChange={e => setAnswer(e.target.value)} rows={6} placeholder="Опишите своё мнение, объясните возможные варианты дальнейших действий и ограничения дистанционной консультации…" required /><div className="editor-actions">{data.allow_ai_processing && <button type="button" className="button secondary" onClick={() => runAI('draft-answer')} disabled={aiBusy}><Sparkles size={16} />{aiBusy ? 'Готовим…' : 'Подготовить черновик ИИ'}</button>}<button className="button primary" disabled={busy}>{busy ? 'Публикуем…' : ownAnswer ? 'Обновить ответ' : 'Опубликовать ответ'}<Send size={15} /></button></div></form>}

        {user.role === 'doctor' && data.allow_collaboration && data.status === 'open' && <section className="panel collaboration-panel"><div className="panel-heading"><div><h2>Совместный разбор врачами</h2><p>Внутреннее обсуждение доступно только подключённым специалистам.</p></div><span className="collab-count"><Users size={15} />{data.internal_discussion.length} сообщений</span></div>
          {!data.is_participant ? <div className="join-card"><Users size={22} /><div><b>Подключитесь к обсуждению</b><p>Вы сможете обмениваться мнениями с коллегами, не раскрывая внутреннюю переписку пациенту.</p></div><button className="button secondary" onClick={join}>Подключиться</button></div> : <><div className="internal-note"><ShieldCheck size={15} />Закрытое пространство врачей. Пациент не видит эти сообщения.</div><div className="discussion-list">{data.internal_discussion.map(row => <div className="discussion-item" key={row.id}><b>{row.doctor_name}</b><span>{date(row.created_at)}</span><p>{row.body}</p></div>)}</div><form className="inline-compose" onSubmit={sendDiscussion}><input value={discussion} onChange={e => setDiscussion(e.target.value)} placeholder="Комментарий для коллег…" /><button className="button secondary" disabled={!discussion.trim()}><Send size={15} />Отправить</button></form></>}
        </section>}

        <section className="panel chat-panel"><div className="panel-heading"><div><h2>Чат по обращению</h2><p>Общение пациента с подключёнными врачами</p></div><span className="live-dot">Обновляется</span></div><div className="chat-messages">{data.messages.length === 0 ? <div className="chat-empty">Сообщений пока нет</div> : data.messages.map(msg => <ChatBubble key={msg.id} message={msg} currentUser={user} />)}</div>
          {(isPatientOwner && data.status === 'open' || user.role === 'doctor' && data.is_participant && data.status === 'open') && <form className="chat-compose" onSubmit={sendMessage}><input value={message} onChange={e => setMessage(e.target.value)} placeholder="Напишите сообщение…" /><button className="send-button" disabled={!message.trim() || busy}><Send size={17} /></button></form>}
          {isPatientOwner && data.status === 'open' && data.allow_ai_processing && <div className="ai-helper-row"><input value={helperQuestion} onChange={e => setHelperQuestion(e.target.value)} placeholder="Например: какие вопросы стоит задать врачу?" /><button className="button subtle" onClick={() => runAI('patient-helper')} disabled={aiBusy}><Bot size={16} />Спросить ИИ</button></div>}
        </section>
      </div>

      <aside className="case-side-column">
        <div className="panel side-summary"><h3>Карточка обращения</h3><div className="side-fact"><span>Специальность</span><b>{data.specialty}</b></div><div className="side-fact"><span>Статус</span><b>{statusLabel(data.status)}</b></div><div className="side-fact"><span>Ответы</span><b>{data.answers.length}</b></div><div className="side-fact"><span>Совместный разбор</span><b>{data.allow_collaboration ? 'Доступен' : 'Нет'}</b></div></div>
        {isPatientOwner && data.status === 'open' && <div className="panel side-help"><div className="side-help-icon"><MessageCircle size={20} /></div><h3>Выберите лучший ответ</h3><p>Когда получите подходящие ответы, отметьте наиболее полезный. Врач получит вашу оценку и вознаграждение за консультацию.</p><div className="side-help-foot">Выбор доступен один раз</div></div>}
        {isPatientOwner && data.status === 'selected' && selectedDoctor && !followup && <div className="panel followup-card"><span className="eyebrow">СЛЕДУЮЩИЙ ШАГ</span><div className="selected-doctor"><div className="avatar doctor-avatar">{selectedDoctor.full_name.slice(0, 1)}</div><div><b>{selectedDoctor.full_name}</b><span>{selectedDoctor.specialty}</span><span className="doctor-rating-inline">★ {selectedDoctor.rating_average.toFixed(1)} · {selectedDoctor.rating_count} оценок</span></div></div><h3>Продолжить с этим врачом?</h3><p>Можно заказать отдельное персональное сопровождение по тарифу выбранного специалиста.</p><div className="followup-price">{money(selectedDoctor.followup_price_rub)}</div><span className="muted tiny">Стоимость сопровождения врача</span>{selectedDoctor.followup_price_rub > 0 ? <button className="button primary full" onClick={requestFollowup}>Запросить сопровождение</button> : <div className="success-note">Врач пока не установил тариф сопровождения.</div>}</div>}
        {followup && <div className="panel followup-card"><span className="eyebrow">ПЕРСОНАЛЬНОЕ СОПРОВОЖДЕНИЕ</span><h3>{statusLabel(followup.status)}</h3><p>Врач: {followup.doctor?.full_name || selectedDoctor?.full_name || 'Выбранный специалист'}. Стоимость: {money(followup.amount_rub)}.</p>{user.role === 'doctor' && followup.status === 'requested' && <div className="followup-actions"><button className="button primary full" onClick={() => updateFollowup('awaiting_payment')}>Подтвердить запрос</button><button className="button danger-outline full" onClick={() => updateFollowup('declined')}>Отклонить</button></div>}{isPatientOwner && ['requested','awaiting_payment'].includes(followup.status) && <button className="button danger-outline full" onClick={() => updateFollowup('cancelled')}>Отменить запрос</button>}{isPatientOwner && ['declined','cancelled'].includes(followup.status) && <button className="button primary full" onClick={requestFollowup}>Запросить сопровождение повторно</button>}{followup.status === 'awaiting_payment' && <div className="success-note">Врач подтвердил запрос. После подтверждения оплаты администратором откроется отдельный чат сопровождения.</div>}</div>}
        {followup?.status === 'active' && <div className="panel followup-chat"><div className="panel-heading"><div><h3>Чат сопровождения</h3><p>Отдельный канал общения по согласованному тарифу</p></div><span className="status-chip selected">Активно</span></div><div className="chat-messages">{followupMessages.map(msg => <ChatBubble key={msg.id} message={msg} currentUser={user} />)}</div><form className="chat-compose" onSubmit={sendFollowupMessage}><input value={followupMessage} onChange={e => setFollowupMessage(e.target.value)} placeholder="Сообщение врачу…" /><button className="send-button" disabled={!followupMessage.trim()}><Send size={17} /></button></form></div>}
        {user.role === 'doctor' && data.allow_ai_processing && <div className="panel ai-tools"><div className="ai-tools-title"><Bot size={19} /><h3>ИИ-помощник врача</h3></div><p>Систематизация информации и подготовка черновика для проверки специалистом.</p><button className="button secondary full" onClick={() => runAI('summary')} disabled={aiBusy}><Sparkles size={16} />Сформировать сводку случая</button>{aiText && <div className="ai-result"><div className="ai-result-top"><b>Результат ИИ</b><button className="icon-button" onClick={() => setAiText('')}><X size={15} /></button></div><pre>{aiText}</pre></div>}</div>}
        {user.role === 'doctor' && !data.allow_ai_processing && <div className="panel ai-consent-note"><Bot size={18} /><div><b>ИИ не подключён к этому случаю</b><p>Пациент не разрешил передачу материалов в RouterAI. Работайте с исходными документами вручную.</p></div></div>}
        {user.role === 'doctor' && <div className="panel tariff-hint"><Banknote size={19} /><div><b>Тариф сопровождения</b><p>{user.doctor_profile?.followup_price_rub ? money(user.doctor_profile.followup_price_rub) : 'Не установлен'}</p><span>Настраивается в профиле врача. Это отдельная услуга после выбора лучшего ответа.</span></div></div>}
      </aside>
    </div>
  </>
}

function AnswerCard({ answer, isSelected, isPatient, isOpen, rating, setRating, ratingComment, setRatingComment, onChoose }: {
  answer: Answer; isSelected: boolean; isPatient: boolean; isOpen: boolean; rating: string; setRating: (v: string) => void; ratingComment: string; setRatingComment: (v: string) => void; onChoose: () => void
}) {
  return <article className={isSelected ? 'answer-card selected' : 'answer-card'}><div className="answer-doctor"><div className="avatar doctor-avatar">{answer.doctor.full_name.slice(0, 1)}</div><div className="answer-doctor-info"><b>{answer.doctor.full_name}</b><span>{answer.doctor.specialty} {answer.doctor.is_verified && <BadgeCheck size={14} className="verified-icon" />}</span><small>★ {answer.doctor.rating_average.toFixed(1)} · {answer.doctor.rating_count} оценок · {answer.doctor.answers_count} ответов</small></div><span className="answer-date">{date(answer.created_at)}</span></div><p className="answer-body">{answer.body}</p>
    {isSelected && <div className="selected-answer-label"><CheckCircle2 size={16} />Выбран лучший ответ</div>}
    {isPatient && isOpen && <div className="choose-answer-box"><div className="rating-select"><label>Ваша оценка</label><select value={rating} onChange={e => setRating(e.target.value)}><option value="5">★★★★★ — Отлично</option><option value="4">★★★★☆ — Хорошо</option><option value="3">★★★☆☆ — Удовлетворительно</option><option value="2">★★☆☆☆ — Плохо</option><option value="1">★☆☆☆☆ — Очень плохо</option></select></div><input value={ratingComment} onChange={e => setRatingComment(e.target.value)} placeholder="Комментарий к оценке (необязательно)" /><button className="button primary" onClick={onChoose}>Выбрать лучшим</button></div>}
  </article>
}

function ChatBubble({ message, currentUser }: { message: ChatMessage; currentUser: User }) {
  const mine = message.sender_id === currentUser.id
  return <div className={mine ? 'chat-message mine' : message.sender_role === 'ai' ? 'chat-message ai' : 'chat-message'}><div className="chat-message-meta"><b>{mine ? 'Вы' : message.sender_name}</b><span>{date(message.created_at)}</span></div><p>{message.body}</p></div>
}

function AdminDashboard({ notify }: { notify: (message: string) => void }) {
  const [summary, setSummary] = useState<any>(null)
  const [doctors, setDoctors] = useState<any[]>([])
  const [followups, setFollowups] = useState<any[]>([])
  const [payouts, setPayouts] = useState<any[]>([])
  const [reward, setReward] = useState('1000')
  const [busy, setBusy] = useState(false)
  const load = useCallback(async () => {
    try {
      const [s, d, cfg, f, p] = await Promise.all([api<any>('/admin/summary'), api<any[]>('/admin/doctors'), api<any>('/admin/settings'), api<any[]>('/followups/mine'), api<any[]>('/admin/payouts')])
      setSummary(s); setDoctors(d); setReward(String(cfg.answer_reward_rub)); setFollowups(f); setPayouts(p)
    } catch (e) { notify(e instanceof Error ? e.message : 'Ошибка загрузки панели') }
  }, [notify])
  useEffect(() => { load() }, [load])
  const verify = async (id: number, verified: boolean) => {
    try { await api(`/admin/doctors/${id}/verify`, { method: 'PATCH', body: JSON.stringify({ verified }) }); await load(); notify(verified ? 'Врач подтверждён' : 'Подтверждение снято') }
    catch (e) { notify(e instanceof Error ? e.message : 'Не удалось изменить статус') }
  }
  const saveReward = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true)
    try { await api('/admin/settings', { method: 'PATCH', body: JSON.stringify({ answer_reward_rub: Number(reward) }) }); notify('Вознаграждение за лучший ответ сохранено') }
    catch (e) { notify(e instanceof Error ? e.message : 'Ошибка сохранения') }
    finally { setBusy(false) }
  }
  const markFollowupPaid = async (id: number) => {
    try { await api(`/admin/followups/${id}/mark-paid`, { method: 'POST' }); await load(); notify('Оплата отмечена, сопровождение активировано') }
    catch (e) { notify(e instanceof Error ? e.message : 'Не удалось активировать сопровождение') }
  }
  const markPayoutPaid = async (id: number) => {
    try { await api(`/admin/payouts/${id}/mark-paid`, { method: 'POST' }); await load(); notify('Выплата отмечена как произведённая') }
    catch (e) { notify(e instanceof Error ? e.message : 'Не удалось отметить выплату') }
  }
  return <>
    <div className="welcome-row"><div><span className="eyebrow">УПРАВЛЕНИЕ ПЛАТФОРМОЙ</span><h1>Панель администратора</h1><p className="muted">Контроль обращений, врачей и финансовых правил MVP.</p></div><div className="admin-mark"><ShieldCheck size={23} /><span>Администратор</span></div></div>
    {summary && <div className="metric-row admin-metrics"><Metric icon={<Users />} label="Пациенты" value={String(summary.patients)} /><Metric icon={<Stethoscope />} label="Врачи" value={String(summary.doctors)} /><Metric icon={<BadgeCheck />} label="Верифицированы" value={String(summary.verified_doctors)} /><Metric icon={<MessageCircle />} label="Открытые обращения" value={String(summary.open_cases)} /><Metric icon={<CheckCircle2 />} label="Выбран лучший ответ" value={String(summary.selected_cases)} /></div>}
    <div className="admin-grid"><section className="panel"><div className="panel-heading"><div><h2>Проверка врачей</h2><p>Только подтверждённые специалисты видят открытые обращения.</p></div><span className="count-pill">{doctors.length}</span></div><div className="admin-doctor-list">{doctors.map(doc => <div className="admin-doctor-row" key={doc.id}><div className="avatar doctor-avatar">{doc.full_name.slice(0, 1)}</div><div className="admin-doctor-copy"><b>{doc.full_name}</b><span>{doc.doctor_profile?.specialty} · {doc.email}</span><small>{doc.doctor_profile?.qualification || 'Квалификация не заполнена'}</small></div><span className={doc.doctor_profile?.is_verified ? 'verified-status' : 'pending-status'}>{doc.doctor_profile?.is_verified ? 'Подтверждён' : 'Проверка'}</span><button className={doc.doctor_profile?.is_verified ? 'button danger-outline small-button' : 'button secondary small-button'} onClick={() => verify(doc.id, !doc.doctor_profile?.is_verified)}>{doc.doctor_profile?.is_verified ? 'Снять' : 'Подтвердить'}</button></div>)}</div></section>
      <section className="panel pricing-panel"><div className="panel-heading"><div><h2>Вознаграждение врачу</h2><p>Начисляется врачу, чей ответ пациент выбрал лучшим.</p></div><Banknote size={20} /></div><form onSubmit={saveReward}><label>Сумма за выбранный ответ, ₽<input type="number" min="0" step="50" value={reward} onChange={e => setReward(e.target.value)} /></label><button className="button primary full" disabled={busy}>{busy ? 'Сохраняем…' : 'Сохранить тариф'}</button></form><div className="warning-note"><ShieldCheck size={16} />В MVP начисления отражаются во внутреннем балансе. Реальные выплаты врачам и приём платежей пациентов пока не подключены.</div></section></div>
    <section className="panel admin-followups"><div className="panel-heading"><div><h2>Запросы на сопровождение</h2><p>После подтверждения врачом администратор вручную отмечает получение оплаты.</p></div><span className="count-pill">{followups.length}</span></div>{followups.length === 0 ? <div className="empty-docs">Запросов пока нет</div> : <div className="admin-doctor-list">{followups.map(item => <div className="admin-doctor-row" key={item.id}><div className="specialty-icon"><MessageCircle size={18} /></div><div className="admin-doctor-copy"><b>Запрос №{item.id} · {item.patient_name}</b><span>{item.doctor?.full_name} · обращение №{item.case_id}</span><small>{money(item.amount_rub)} · {statusLabel(item.status)}</small></div>{item.status === 'awaiting_payment' && <button className="button primary small-button" onClick={() => markFollowupPaid(item.id)}>Отметить оплату</button>}</div>)}</div>}</section>
    <section className="panel admin-followups"><div className="panel-heading"><div><h2>Начисления врачам</h2><p>Реестр вознаграждений за лучшие ответы и оплаченные сопровождения.</p></div><span className="count-pill">{payouts.filter(item => item.status === 'pending').length} ожидают</span></div>{payouts.length === 0 ? <div className="empty-docs">Начислений пока нет</div> : <div className="admin-doctor-list">{payouts.map(item => <div className="admin-doctor-row" key={item.id}><div className="specialty-icon"><Banknote size={18} /></div><div className="admin-doctor-copy"><b>{item.doctor_name} · {money(item.amount_rub)}</b><span>{item.description}</span><small>{date(item.created_at)} · {statusLabel(item.status)}</small></div>{item.status === 'pending' && <button className="button primary small-button" onClick={() => markPayoutPaid(item.id)}>Отметить выплату</button>}</div>)}</div>}</section>
  </>
}

function DoctorWallet() {
  const [data, setData] = useState<any>(null)
  const [error, setError] = useState('')
  useEffect(() => { api<any>('/doctor/wallet').then(setData).catch(e => setError(e.message)) }, [])
  if (error) return <div className="error-box">{error}</div>
  if (!data) return <div className="loading-inline"><div className="spinner" />Загружаем баланс…</div>
  return <><div className="welcome-row"><div><span className="eyebrow">ФИНАНСЫ ВРАЧА</span><h1>Начисления и выплаты</h1><p className="muted">История вознаграждений за выбранные пациентами ответы.</p></div></div><div className="wallet-hero"><div><span>Текущий внутренний баланс</span><strong>{money(data.balance_rub)}</strong><small>Начисления за лучшие ответы</small></div><div className="wallet-hero-icon"><Wallet size={34} /></div></div><div className="panel"><div className="panel-heading"><div><h2>История начислений</h2><p>Вознаграждения и статусы обработки</p></div></div>{data.transactions.length === 0 ? <EmptyState icon={<Banknote size={22} />} title="Начислений пока нет" text="Когда пациент выберет ваш ответ лучшим, начисление появится здесь." /> : <div className="transaction-list">{data.transactions.map((row: any) => <div className="transaction-row" key={row.id}><div className="transaction-icon"><Banknote size={18} /></div><div className="transaction-copy"><b>{row.description}</b><span>{date(row.created_at)} · {statusLabel(row.status)}</span></div><strong>+{money(row.amount_rub)}</strong></div>)}</div>}</div><div className="disclaimer-line"><ShieldCheck size={16} />{data.payout_note}</div></>
}

function DoctorProfilePage({ user, onUpdated, notify }: { user: User; onUpdated: (u: User) => void; notify: (message: string) => void }) {
  const profile = user.doctor_profile
  const [specialty, setSpecialty] = useState(profile?.specialty || '')
  const [qualification, setQualification] = useState(profile?.qualification || '')
  const [bio, setBio] = useState(profile?.bio || '')
  const [price, setPrice] = useState(String(profile?.followup_price_rub || 0))
  const [busy, setBusy] = useState(false)
  const save = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true)
    try {
      await api('/doctor/profile', { method: 'PATCH', body: JSON.stringify({ specialty, qualification, bio, followup_price_rub: Number(price) }) })
      const updated = await api<User>('/auth/me'); onUpdated(updated); notify('Профиль врача сохранён')
    } catch (e) { notify(e instanceof Error ? e.message : 'Не удалось сохранить профиль') }
    finally { setBusy(false) }
  }
  return <><div className="welcome-row"><div><span className="eyebrow">ПРОФИЛЬ СПЕЦИАЛИСТА</span><h1>Мой профиль</h1><p className="muted">Информация, которую видит пациент рядом с вашим ответом.</p></div><span className={profile?.is_verified ? 'verified-status large' : 'pending-status large'}>{profile?.is_verified ? '✓ Верифицирован' : 'Ожидает проверки'}</span></div><form className="panel profile-form" onSubmit={save}><div className="form-grid"><label>ФИО<input value={user.full_name} disabled /></label><label>Email<input value={user.email} disabled /></label><label>Специальность<input value={specialty} onChange={e => setSpecialty(e.target.value)} required /></label><label>Квалификация<textarea value={qualification} onChange={e => setQualification(e.target.value)} rows={3} placeholder="Образование, категория, стаж…" /></label><label className="span-2">О себе<textarea value={bio} onChange={e => setBio(e.target.value)} rows={4} placeholder="Профессиональные интересы и направления работы…" /></label><label>Тариф персонального сопровождения, ₽<input type="number" min="0" step="100" value={price} onChange={e => setPrice(e.target.value)} /><small>Отдельная услуга после выбора вашего ответа лучшим.</small></label></div><div className="form-actions"><span className="muted tiny">Рейтинг: ★ {profile?.rating_average.toFixed(1) || '0.0'} · {profile?.rating_count || 0} оценок</span><button className="button primary" disabled={busy}>{busy ? 'Сохраняем…' : 'Сохранить профиль'}</button></div></form></>
}

function Metric({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return <div className="metric-card"><div className="metric-icon">{icon}</div><div><span>{label}</span><strong>{value}</strong></div></div>
}

function EmptyState({ icon, title, text, action }: { icon: ReactNode; title: string; text: string; action?: ReactNode }) {
  return <div className="empty-state"><div className="empty-icon">{icon}</div><h3>{title}</h3><p>{text}</p>{action}</div>
}

export default App
