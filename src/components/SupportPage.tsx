import { Heart, ShieldCheck, Sparkles, RefreshCw, Copy } from 'lucide-react'

export default function SupportPage() {
  return (
    <section className="page-wrap support-page">
      <div className="support-content">
        <div className="eyebrow"><Heart size={14} /> APOIE O PROJETO</div>
        <h1>Ajude o NEXA TV a continuar evoluindo.</h1>
        <p className="support-intro">
          O desenvolvimento e as atualizações do aplicativo e do site têm custos todos os meses.
          Se puder contribuir, você ajuda o NEXA TV a continuar gratuito e sem anúncios.
        </p>

        <div className="support-benefits">
          <div><ShieldCheck size={18} /><span><b>Sem anúncios</b><small>Nada interrompendo o que você usa</small></span></div>
          <div><RefreshCw size={18} /><span><b>Atualizações constantes</b><small>Melhorias para o app e o site</small></span></div>
          <div><Sparkles size={18} /><span><b>Sem mensalidade</b><small>O app continua gratuito</small></span></div>
        </div>

        <div className="pix-card">
          <div className="pix-mark">PIX</div>
          <div>
            <h2>Contribua via Pix</h2>
            <p>A chave Pix será adicionada aqui quando estiver pronta.</p>
          </div>
          <button className="pix-copy-btn" disabled title="Chave Pix ainda não cadastrada"><Copy size={17} /> Copiar chave Pix</button>
        </div>

        <p className="support-note">Toda contribuição é voluntária. Obrigado por apoiar o NEXA TV. <Heart size={14} /></p>
      </div>
    </section>
  )
}
