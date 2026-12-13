import { useEffect, useState } from 'react'
import { Link2, Plus, ShieldCheck, Trash2 } from 'lucide-react'

type AddonEntry = { id: string; url: string; name: string }
type Provider = 'TorBox' | 'Real-Debrid' | 'AllDebrid' | 'Premiumize'
type AddonSettings = { addons: AddonEntry[]; providers: Partial<Record<Provider, { enabled: boolean; token: string }>> }

const STORAGE_KEY = 'nexa_addon_settings'
const SESSION_KEY = 'nexa_debrid_session_settings'
const providers: Provider[] = ['TorBox', 'Real-Debrid', 'AllDebrid', 'Premiumize']

function readSettings(): AddonSettings {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') as Partial<AddonSettings>
    const session = JSON.parse(sessionStorage.getItem(SESSION_KEY) || '{}') as Partial<AddonSettings>
    return { addons: Array.isArray(value.addons) ? value.addons : [], providers: session.providers || {} }
  } catch {
    return { addons: [], providers: {} }
  }
}

export default function AddonsPage({ onBack }: { onBack: () => void }) {
  const [settings, setSettings] = useState<AddonSettings>(readSettings)
  const [url, setUrl] = useState('')
  const [feedback, setFeedback] = useState('')

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ addons: settings.addons }))
      sessionStorage.setItem(SESSION_KEY, JSON.stringify({ providers: settings.providers }))
    } catch { setFeedback('Não foi possível salvar as configurações nesta sessão.') }
  }, [settings])

  function addAddon(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const value = url.trim().replace(/^stremio:\/\//i, 'https://')
    try {
      const parsed = new URL(value)
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error()
      if (settings.addons.some(addon => addon.url === parsed.toString())) {
        setFeedback('Esse endereço já está cadastrado.')
        return
      }
      setSettings(current => ({
        ...current,
        addons: [...current.addons, { id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, url: parsed.toString(), name: parsed.hostname }]
      }))
      setUrl('')
      setFeedback('Endereço do addon salvo neste dispositivo.')
    } catch {
      setFeedback('Informe um endereço HTTP ou HTTPS válido do manifesto.')
    }
  }

  function updateProvider(provider: Provider, changes: Partial<{ enabled: boolean; token: string }>) {
    setSettings(current => ({
      ...current,
      providers: { ...current.providers, [provider]: { enabled: false, token: '', ...current.providers[provider], ...changes } }
    }))
  }

  return (
    <section className="page-wrap addons-page">
      <div className="page-heading"><div><div className="eyebrow">INTEGRAÇÕES</div><h1>Addons Stremio e Debrid</h1><p>Configure fontes compatíveis com conteúdo ao qual você tem autorização de acesso.</p></div></div>
      <div className="addons-layout">
        <div className="settings-card addons-manifest-card">
          <div className="settings-card-head"><span className="settings-icon"><Link2 /></span><div><h3>Addons Stremio</h3><p>Cadastre o endereço do manifesto do addon.</p></div></div>
          <form onSubmit={addAddon}>
            <label className="field-label" htmlFor="stremio-manifest">URL do manifesto</label>
            <div className="addon-url-row"><input id="stremio-manifest" className="field" value={url} onChange={event => setUrl(event.target.value)} placeholder="https://exemplo.com/manifest.json" /><button className="primary-btn" type="submit"><Plus size={16} /> Adicionar</button></div>
          </form>
          {feedback && <p className="addon-feedback" role="status">{feedback}</p>}
          {settings.addons.length ? <div className="addon-list">{settings.addons.map(addon => (
            <div className="addon-list-row" key={addon.id}><span className="settings-icon"><Link2 /></span><span><b>{addon.name}</b><small>{addon.url}</small></span><button className="icon-btn danger" onClick={() => setSettings(current => ({ ...current, addons: current.addons.filter(item => item.id !== addon.id) }))} aria-label={`Remover ${addon.name}`}><Trash2 size={17} /></button></div>
          ))}</div> : <div className="addon-empty-state">Nenhum addon configurado.</div>}
          <p className="security-note">O endereço fica salvo neste dispositivo. O NEXA ainda não carrega catálogos ou streams de addons Stremio.</p>
        </div>
        <div className="settings-card debrid-card">
          <div className="settings-card-head"><span className="settings-icon"><ShieldCheck /></span><div><h3>Provedores Debrid</h3><p>Credenciais opcionais dos serviços que você utiliza.</p></div></div>
          {providers.map(provider => {
            const config = settings.providers[provider]
            return <div className="debrid-provider" key={provider}>
              <input type="checkbox" checked={config?.enabled || false} onChange={event => updateProvider(provider, { enabled: event.target.checked })} aria-label={`Ativar ${provider}`} />
              <b>{provider}</b>
              <input className="field" type="password" autoComplete="off" value={config?.token || ''} onChange={event => updateProvider(provider, { token: event.target.value })} placeholder={`Chave / token ${provider}`} />
            </div>
          })}
          <p className="security-note"><ShieldCheck size={14} /> As chaves ficam nesta sessão e não são enviadas. A reprodução via Debrid ainda não está integrada ao NEXA.</p>
        </div>
      </div>
      <button className="secondary-btn addons-back-btn" onClick={onBack}>Voltar para Ajustes</button>
    </section>
  )
}
