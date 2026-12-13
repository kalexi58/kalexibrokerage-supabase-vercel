import { useEffect, useState } from "react";
import { Gift, X } from "lucide-react";

type ChristmasExperienceProps = { name?: string | null };

export function ChristmasExperience({ name }: ChristmasExperienceProps) {
  const [welcomeOpen, setWelcomeOpen] = useState(true);
  const [chatOpen, setChatOpen] = useState(false);
  const firstName = name?.trim().split(/\\s+/)[0] || "Kalexi teammate";

  useEffect(() => {
    const timer = window.setTimeout(() => setWelcomeOpen(false), 8500);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <>
      <div aria-hidden="true" className="kalexi-santa-runner">🎅　🛷　🎁</div>
      <div aria-hidden="true" className="kalexi-christmas-lights">
        {Array.from({ length: 18 }, (_, i) => <span key={i} />)}
      </div>

      {welcomeOpen && (
        <div className="kalexi-santa-welcome" role="dialog" aria-label="Christmas greeting">
          <div className="kalexi-santa-card">
            <button type="button" onClick={() => setWelcomeOpen(false)} aria-label="Close Christmas greeting" className="kalexi-santa-close"><X className="h-5 w-5" /></button>
            <div className="kalexi-santa-big" aria-hidden="true">🎅</div>
            <div className="kalexi-santa-gifts" aria-hidden="true"><span>🎁</span><span>🌹</span><span>✨</span><span>🎁</span><span>🌺</span></div>
            <p className="kalexi-santa-eyebrow">KALEXI SEASONAL CELEBRATION</p>
            <h2>Happy Christmas, {firstName}!</h2>
            <p>May your season be filled with joy, peace and new opportunities. Santa sends warm wishes to you and the whole Kalexi team.</p>
            <button type="button" className="kalexi-santa-continue" onClick={() => setWelcomeOpen(false)}>Enter workspace ✨</button>
          </div>
        </div>
      )}

      <div className="kalexi-santa-chat">
        {chatOpen && (
          <div className="kalexi-santa-chat-bubble" role="status">
            <strong>🎅 Santa at Kalexi</strong>
            <p>Happy Christmas, {firstName}! Wishing you a joyful season and a successful year ahead. 🎁</p>
          </div>
        )}
        <button type="button" className="kalexi-santa-chat-button" onClick={() => setChatOpen((open) => !open)} aria-label="Open Santa Christmas greeting">
          <span aria-hidden="true">🎅</span><i aria-hidden="true">👋</i>
        </button>
      </div>

      <style>{`
        @keyframes kalexi-run-across { 0% { transform:translateX(-20vw); } 100% { transform:translateX(110vw); } }
        @keyframes kalexi-lights-glow { 0%,100% { opacity:.68; filter:brightness(.9); } 50% { opacity:1; filter:brightness(1.55); } }
        @keyframes kalexi-santa-enter { 0% { transform:translateY(70px) scale(.72); opacity:0; } 65% { transform:translateY(-8px) scale(1.03); opacity:1; } 100% { transform:translateY(0) scale(1); opacity:1; } }
        @keyframes kalexi-santa-run { 0%,100% { transform:translateX(0) rotate(-3deg); } 25% { transform:translateX(7px) rotate(4deg); } 50% { transform:translateX(0) rotate(-2deg); } 75% { transform:translateX(-7px) rotate(4deg); } }
        @keyframes kalexi-gift-float { 0%,100% { transform:translateY(0) rotate(-8deg); } 50% { transform:translateY(-12px) rotate(8deg); } }
        @keyframes kalexi-hand-wave { 0%,100% { transform:rotate(12deg); } 50% { transform:rotate(-24deg); } }
        .kalexi-santa-runner { position:absolute; top:18px; left:0; z-index:94; pointer-events:none; white-space:nowrap; font-size:24px; animation:kalexi-run-across 18s linear infinite; }
        .kalexi-seasonal-christmas .workspace-main h1:after { content:" 🧣"; display:inline-block; filter:drop-shadow(0 2px 3px rgba(185,28,28,.25)); }
        .kalexi-christmas-lights { position:absolute; z-index:95; top:0; left:0; right:0; height:17px; display:flex; justify-content:space-around; pointer-events:none; border-top:2px solid #176b3a; }
        .kalexi-christmas-lights span { width:9px; height:13px; margin-top:2px; border-radius:50% 50% 45% 45%; background:#ef4444; box-shadow:0 0 10px currentColor; animation:kalexi-lights-glow 1.4s ease-in-out infinite; }
        .kalexi-christmas-lights span:nth-child(3n) { background:#22c55e; animation-delay:.35s; }
        .kalexi-christmas-lights span:nth-child(3n + 1) { background:#facc15; animation-delay:.7s; }
        .kalexi-christmas-lights span:nth-child(3n + 2) { background:#60a5fa; animation-delay:1s; }
        .kalexi-santa-welcome { position:fixed; inset:0; z-index:9998; display:grid; place-items:center; padding:20px; background:radial-gradient(circle at 50% 35%,rgba(22,101,52,.82),rgba(5,24,18,.94)); backdrop-filter:blur(7px); }
        .kalexi-santa-card { position:relative; width:min(100%,560px); overflow:hidden; border:1px solid rgba(255,255,255,.35); border-radius:28px; padding:30px 26px 26px; text-align:center; color:white; background:linear-gradient(145deg,#0b6b3a 0%,#123d32 48%,#8f1528 100%); box-shadow:0 28px 90px rgba(0,0,0,.42); animation:kalexi-santa-enter .7s cubic-bezier(.2,.8,.2,1) both; }
        .kalexi-santa-card:before { content:""; position:absolute; inset:0; pointer-events:none; background:radial-gradient(circle at 10% 8%,rgba(255,255,255,.2),transparent 28%),radial-gradient(circle at 90% 80%,rgba(255,214,102,.2),transparent 30%); }
        .kalexi-santa-close { position:absolute; top:14px; right:14px; z-index:2; display:grid; place-items:center; width:36px; height:36px; border-radius:50%; background:rgba(255,255,255,.16); }
        .kalexi-santa-big { position:relative; font-size:clamp(90px,20vw,150px); line-height:1.15; filter:drop-shadow(0 12px 12px rgba(0,0,0,.22)); animation:kalexi-santa-run 1.5s ease-in-out infinite; }
        .kalexi-santa-gifts { position:relative; display:flex; justify-content:center; gap:20px; margin:8px 0 16px; font-size:28px; }
        .kalexi-santa-gifts span { animation:kalexi-gift-float 1.8s ease-in-out infinite; }
        .kalexi-santa-gifts span:nth-child(even) { animation-delay:.45s; }
        .kalexi-santa-eyebrow { position:relative; font-size:10px; font-weight:800; letter-spacing:.22em; color:#fde68a; }
        .kalexi-santa-card h2 { position:relative; margin-top:9px; font-size:clamp(28px,6vw,42px); line-height:1.08; font-weight:900; text-shadow:0 3px 16px rgba(0,0,0,.25); }
        .kalexi-santa-card p:not(.kalexi-santa-eyebrow) { position:relative; max-width:420px; margin:14px auto 0; font-size:15px; line-height:1.65; color:rgba(255,255,255,.9); }
        .kalexi-santa-continue { position:relative; margin-top:22px; border-radius:999px; padding:12px 22px; color:#14532d; background:#fef3c7; font-size:14px; font-weight:800; box-shadow:0 8px 24px rgba(0,0,0,.2); }
        .kalexi-santa-chat { position:fixed; right:18px; bottom:22px; z-index:96; display:flex; align-items:end; gap:10px; }
        .kalexi-santa-chat-button { position:relative; display:grid; place-items:center; width:58px; height:58px; border:2px solid white; border-radius:50%; background:linear-gradient(145deg,#dc2626,#991b1b); box-shadow:0 8px 26px rgba(0,0,0,.22); font-size:32px; }
        .kalexi-santa-chat-button i { position:absolute; top:0; right:-4px; font-size:19px; font-style:normal; transform-origin:bottom left; animation:kalexi-hand-wave .8s ease-in-out infinite; }
        .kalexi-santa-chat-bubble { width:min(270px,calc(100vw - 110px)); padding:14px 16px; border:1px solid #f5d58b; border-radius:16px 16px 4px 16px; background:#fffdf5; color:#26352b; box-shadow:0 10px 30px rgba(0,0,0,.18); font-size:13px; line-height:1.5; }
        .kalexi-santa-chat-bubble p { margin-top:5px; }
        @media (prefers-reduced-motion:reduce) { .kalexi-santa-runner,.kalexi-christmas-lights span,.kalexi-santa-big,.kalexi-santa-gifts span,.kalexi-santa-chat-button i { animation:none; } }
      `}</style>
    </>
  );
}
