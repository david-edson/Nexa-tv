import { useState } from 'react'
import { Check, Plus, Trash2, X } from 'lucide-react'
import { MAX_PROFILES, type Profile } from '../lib/profiles'

const AVATARS = ['🐱', '🦊', '🐼', '🦁', '🐸', '🐧', '🐨', '🦄', '🐯', '🐰']

type ProfileSwitcherProps = {
  profiles: Profile[]
  activeProfileId: string
  askOnStartup: boolean
  onSelect: (id: string) => void
  onClose: () => void
  onAskOnStartupChange: (value: boolean) => void
  onAdd: (profile: Pick<Profile, 'name' | 'avatar' | 'isKids'>) => void
  onUpdate: (id: string, changes: Partial<Pick<Profile, 'name' | 'avatar' | 'isKids'>>) => void
  onRemove: (id: string) => void
}

export default function ProfileSwitcher({
  profiles, activeProfileId, askOnStartup, onSelect, onClose,
  onAskOnStartupChange, onAdd, onUpdate, onRemove
}: ProfileSwitcherProps) {
  const [managing, setManaging] = useState(false)
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [avatar, setAvatar] = useState(AVATARS[0])
  const [isKids, setIsKids] = useState(false)
  const [error, setError] = useState('')

  function addProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const cleanName = name.trim()
    if (!cleanName) {
      setError('Digite um nome para o perfil.')
      return
    }
    if (profiles.some(profile => profile.name.toLocaleLowerCase('pt-BR') === cleanName.toLocaleLowerCase('pt-BR'))) {
      setError('Já existe um perfil com esse nome.')
      return
    }
    onAdd({ name: cleanName, avatar, isKids })
    setName('')
    setAvatar(AVATARS[0])
    setIsKids(false)
    setError('')
    setAdding(false)
    setManaging(false)
  }

  return (
    <div className="profiles-overlay" role="dialog" aria-modal="true" aria-labelledby="profiles-title">
      <button className="profiles-close icon-btn" onClick={onClose} aria-label="Fechar perfis"><X /></button>
      <div className="profiles-content">
        <div className="profiles-eyebrow">NEXA TV</div>
        <h1 style={{ fontWeight: '600' }} id="profiles-title">{managing ? 'Gerenciar perfis' : 'Quem está assistindo?'}</h1>
        <p className="profiles-description">
          {managing ? 'Personalize os perfis deste dispositivo.' : 'Escolha seu perfil para continuar.'}
        </p>

        <div className={`profiles-grid${managing ? ' is-managing' : ''}`}>
          {profiles.map(profile => managing ? (
            <ProfileEditor
              key={profile.id}
              profile={profile}
              others={profiles.filter(other => other.id !== profile.id)}
              canDelete={profiles.length > 1}
              active={profile.id === activeProfileId}
              onUpdate={changes => onUpdate(profile.id, changes)}
              onRemove={() => onRemove(profile.id)}
            />
          ) : (
            <button key={profile.id} className={`profile-choice${profile.id === activeProfileId ? ' active' : ''}`} onClick={() => onSelect(profile.id)}>
              <span className="profile-avatar">{profile.avatar}</span>
              <span className="profile-name">{profile.name}</span>
              {profile.isKids && <small className="profile-kids-tag">KIDS</small>}
            </button>
          ))}

          {!managing && profiles.length < MAX_PROFILES && (
            <button className="profile-choice add-profile-choice" onClick={() => { setManaging(true); setAdding(true) }}>
              <span className="profile-add-icon"><Plus size={38} /></span>
              <span className="profile-name">Adicionar perfil</span>
            </button>
          )}
        </div>

        {managing && adding && (
          <form className="profile-add-form" onSubmit={addProfile}>
            <label className="field-label" htmlFor="new-profile-name">Nome do perfil</label>
            <input id="new-profile-name" className="field" maxLength={24} autoFocus value={name} onChange={event => setName(event.target.value)} placeholder="Ex.: Família" />
            <div className="profile-avatar-picker" aria-label="Escolha um avatar">
              {AVATARS.map(option => (
                <button key={option} type="button" className={avatar === option ? 'selected' : ''} onClick={() => setAvatar(option)} aria-label={`Avatar ${option}`}>{option}</button>
              ))}
            </div>
            <label className="profile-kids-toggle"><input type="checkbox" checked={isKids} onChange={event => setIsKids(event.target.checked)} /> Criar como perfil Kids</label>
            {error && <p className="profile-form-error" role="alert">{error}</p>}
            <button className="primary-btn" type="submit"><Plus size={16} /> Criar perfil</button>
          </form>
        )}

        <div className="profiles-actions">
          <button className="profiles-secondary-btn" onClick={() => { setManaging(value => !value); setAdding(false); setError('') }}>
            {managing ? 'Concluído' : 'Gerenciar perfis'}
          </button>
          <button className="profiles-secondary-btn" onClick={onClose}>Fechar</button>
        </div>

        <label className="profiles-ask-toggle">
          <input type="checkbox" checked={askOnStartup} onChange={event => onAskOnStartupChange(event.target.checked)} />
          <span><Check size={14} /></span>
          Perguntar quem está assistindo ao abrir
        </label>

        <p className="profiles-footnote">
          Favoritos e conteúdos recentes são separados por perfil neste dispositivo. As listas e configurações são compartilhadas.
          Até 10 perfis. O modo Kids mostra apenas filmes e séries com classificação indicativa confiável de até 12 anos; sem classificação, o conteúdo fica oculto.
        </p>
      </div>
    </div>
  )
}

function ProfileEditor({
  profile, others, canDelete, active, onUpdate, onRemove
}: {
  profile: Profile
  others: Profile[]
  canDelete: boolean
  active: boolean
  onUpdate: (changes: Partial<Pick<Profile, 'name' | 'avatar' | 'isKids'>>) => void
  onRemove: () => void
}) {
  const [name, setName] = useState(profile.name)
  const [error, setError] = useState('')

  function saveName() {
    const cleanName = name.trim()
    if (!cleanName) {
      setError('O nome não pode ficar vazio.')
      setName(profile.name)
      return
    }
    if (others.some(other => other.name.toLocaleLowerCase('pt-BR') === cleanName.toLocaleLowerCase('pt-BR'))) {
      setError('Esse nome já está em uso.')
      setName(profile.name)
      return
    }
    onUpdate({ name: cleanName })
    setError('')
  }

  return (
    <article className="profile-editor">
      <div className="profile-editor-heading">
        <span className="profile-avatar small">{profile.avatar}</span>
        {active && <small>EM USO</small>}
        <button className="icon-btn danger" disabled={!canDelete} onClick={() => {
          if (window.confirm(`Remover o perfil "${profile.name}" e seus favoritos recentes?`)) onRemove()
        }} title={canDelete ? 'Remover perfil' : 'O último perfil não pode ser removido'}><Trash2 size={16} /></button>
      </div>
      <label className="field-label">Nome</label>
      <input className="field" maxLength={24} value={name} onChange={event => setName(event.target.value)} onBlur={saveName} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }} />
      {error && <small className="profile-form-error">{error}</small>}
      <div className="profile-avatar-picker compact" aria-label="Escolha um avatar">
        {AVATARS.map(option => (
          <button key={option} type="button" className={profile.avatar === option ? 'selected' : ''} onClick={() => onUpdate({ avatar: option })} aria-label={`Avatar ${option}`}>{option}</button>
        ))}
      </div>
      <label className="profile-kids-toggle"><input type="checkbox" checked={profile.isKids} onChange={event => onUpdate({ isKids: event.target.checked })} /> Perfil Kids (até 12 anos)</label>
    </article>
  )
}
