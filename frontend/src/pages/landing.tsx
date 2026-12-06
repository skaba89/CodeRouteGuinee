import './landing-dsig.css';

const STEPS = [
  ['01', 'Créez votre compte', "Renseignez votre identité et accédez à votre dossier candidat."],
  ['02', 'Préparez votre rendez-vous', "Consultez les centres et créneaux disponibles dans votre espace."],
  ['03', 'Présentez-vous au centre', "Munissez-vous de votre convocation et suivez les consignes communiquées."],
  ['04', 'Suivez votre résultat', "Consultez votre résultat et votre attestation lorsque ceux-ci sont disponibles."],
];
const CATEGORIES = [['A','Moto'],['B','Voiture'],['C','Poids lourd'],['D','Transport en commun'],['E','Remorque']];
const FEATURES = [
  ['Formation', 'Cours, questions illustrées et examens blancs.'],
  ['Réservation', 'Suivi du dossier et des rendez-vous.'],
  ['Accessibilité', 'Parcours numérique adapté aux différents appareils.'],
];

export function LandingPage() {
  return (
    <div className="cr-dsig-public">
      <a className="cr-dsig-skip" href="#cr-dsig-main" onClick={(event) => {
        event.preventDefault();
        document.getElementById('cr-dsig-main')?.focus();
      }}>Aller au contenu</a>
      <header className="cr-dsig-header">
        <div className="cr-dsig-wrap cr-dsig-nav">
          <div className="cr-dsig-brand">
            <svg width="44" height="44" viewBox="0 0 48 48" aria-hidden="true">
              <rect width="48" height="48" rx="12" fill="#087F5B"/>
              <path d="M10 40 20 8h8l10 32H27l-3-17-3 17Z" fill="#fff"/>
              <path d="M24 28v5m0 3v4" stroke="#E8BE63" strokeWidth="2"/>
            </svg>
            <div><strong>CodeRoute Guinée</strong><small>Une solution DSIG Consulting</small></div>
          </div>
          <nav aria-label="Accès au portail" className="cr-dsig-actions">
            <a className="cr-dsig-button cr-dsig-outline" href="#/login">Connexion</a>
            <a className="cr-dsig-button cr-dsig-primary" href="#/register">Créer un compte</a>
          </nav>
        </div>
      </header>
      <main id="cr-dsig-main" tabIndex={-1} className="cr-dsig-wrap">
        <section className="cr-dsig-hero" aria-labelledby="cr-dsig-title">
          <div className="cr-dsig-hero-copy">
            <span className="cr-dsig-kicker">Mobilité · Formation · Guinée</span>
            <h1 id="cr-dsig-title">Votre avenir commence sur la route.</h1>
            <p>Préparez votre permis de conduire et découvrez un parcours numérique conçu pour les candidats, les auto-écoles et les centres d’examen en Guinée.</p>
            <div className="cr-dsig-actions">
              <a className="cr-dsig-button cr-dsig-primary" href="#/register">Créer mon compte candidat</a>
              <a className="cr-dsig-button cr-dsig-outline" href="#/login">J’ai déjà un compte</a>
            </div>
          </div>
          <div className="cr-dsig-hero-photo">
            <img src="/media/exam/guinea/realistic/route-coyah.webp" alt="Route de Coyah en Guinée" width="1280" height="720" />
            <small>Route de Coyah · Sayd224 · <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a> · image recadrée et optimisée · <a href="https://commons.wikimedia.org/wiki/File:Route_de_coyah.jpg">Source</a></small>
          </div>
        </section>
        <aside className="cr-dsig-notice" aria-label="Statut du service">
          <strong>Plateforme en préparation institutionnelle.</strong> Les données de démonstration et les paramètres provisoires ne constituent pas une homologation de la DNTT. Les conditions officielles seront communiquées après validation.
        </aside>
        <section className="cr-dsig-features" aria-label="Fonctionnalités">
          {FEATURES.map(([title, description]) => <article className="cr-dsig-card" key={title}><h2>{title}</h2><p>{description}</p></article>)}
        </section>
        <section className="cr-dsig-section" aria-labelledby="cr-dsig-steps">
          <span className="cr-dsig-label">Parcours candidat</span>
          <h2 id="cr-dsig-steps">Comment ça marche</h2>
          <ol className="cr-dsig-steps">
            {STEPS.map(([number, title, description]) => <li className="cr-dsig-card" key={number}><span className="cr-dsig-number" aria-hidden="true">{number}</span><h3>{title}</h3><p>{description}</p></li>)}
          </ol>
        </section>
        <section className="cr-dsig-section" aria-labelledby="cr-dsig-categories">
          <h2 id="cr-dsig-categories">Catégories de permis</h2>
          <div className="cr-dsig-categories">
            {CATEGORIES.map(([code, label]) => <div className="cr-dsig-card" key={code}><span className="cr-dsig-number">{code}</span><strong>{label}</strong></div>)}
          </div>
        </section>
        <section className="cr-dsig-features cr-dsig-section" aria-label="Services complémentaires">
          <article className="cr-dsig-card"><h2>Vous êtes une auto-école ?</h2><p>Accédez à votre portail partenaire pour suivre vos élèves et leurs résultats.</p><a className="cr-dsig-button cr-dsig-primary" href="#/login">Accès partenaires</a></article>
          <article className="cr-dsig-card"><h2>Entraînez-vous avant l’examen</h2><p>Découvrez le module d’entraînement, distinct de la banque officielle.</p><a className="cr-dsig-button cr-dsig-primary" href="#/register">Commencer l’entraînement</a></article>
        </section>
        <section className="cr-dsig-final"><h2>Prêt à préparer votre code ?</h2><a className="cr-dsig-button cr-dsig-primary" href="#/register">Créer mon compte candidat</a></section>
      </main>
      <footer className="cr-dsig-footer"><strong>CodeRoute Guinée</strong><span>Conception et édition : DSIG Consulting — DataSphere Innovation Guinée</span></footer>
    </div>
  );
}
