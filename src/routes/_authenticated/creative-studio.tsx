import { createFileRoute } from "@tanstack/react-router";
import {
  AudioLines, BrainCircuit, CheckCircle2, Clapperboard, Cloud,
  FileAudio, Film, Layers3, LockKeyhole,
  Music2, Palette, RadioTower, Rocket, Sparkles, WandSparkles,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useSession } from "@/hooks/useSession";
import { allows } from "@/lib/rbac";

export const Route = createFileRoute("/_authenticated/creative-studio")({
  head: () => ({
    meta: [
      { title: "Creative Intelligence Studio — Kalexi System" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: CreativeStudioPage,
});

const modules = [
  { title: "Voice Studio", detail: "Search and preview approved voices, compare accents and delivery styles, save reusable voice presets, and generate narration with consent controls.", output: "Approved voice presets and narration files", requires: "ElevenLabs connection, voice catalogue access, consent records and audio storage", icon: AudioLines, phase: "Phase 1" },
  { title: "Audio Advertisement Studio", detail: "Turn one campaign brief into a timed script, speaker directions, voice tracks, licensed music and sound effects, then mix and export MP3/WAV.", output: "Ready-to-review radio, WhatsApp and social audio adverts", requires: "ChatGPT script workflow, Voice Studio, licensed audio assets and audio mixing/export", icon: RadioTower, phase: "Phase 1" },
  { title: "Music & Sound Lab", detail: "Create original jingles, corporate themes, background beds, transitions and sound effects with clear commercial-use rights.", output: "Licensed music beds, jingles and sound-effect library", requires: "Selected music provider and documented commercial licence", icon: Music2, phase: "Phase 2" },
  { title: "Video Studio", detail: "Plan storyboards, create property and company videos, synchronise narration, add captions and apply approved branding.", output: "Branded vertical and landscape video exports", requires: "Video provider, asset library, voice tracks and rendering pipeline", icon: Film, phase: "Phase 3" },
  { title: "Design Studio", detail: "Produce property flyers, listing cards, posters, social graphics and reusable templates from the Brand Centre.", output: "Editable campaign artwork and publish-ready image files", requires: "Brand Centre integration, image generation/editing and template controls", icon: Palette, phase: "Phase 3" },
  { title: "Campaign Studio", detail: "Build a campaign from one brief, coordinate scripts, audio, video and graphics, and create versions for each channel.", output: "A tracked multi-channel campaign pack", requires: "Working production modules, approval workflow and campaign analytics", icon: Rocket, phase: "Phase 4" },
  { title: "Creative Library", detail: "Securely organise briefs, drafts, approved assets, generated files, versions, reusable scripts and campaign packs.", output: "Searchable, versioned creative asset library", requires: "Private storage, role permissions, retention rules and version history", icon: Layers3, phase: "Foundation" },
  { title: "Learning & Quality Lab", detail: "Compare approved advert versions, record human feedback, measure available campaign results and recommend improvements.", output: "Evidence-based creative performance reports", requires: "Approved feedback, campaign metrics and auditable evaluation history", icon: BrainCircuit, phase: "Phase 4" },
];

const providers = [
  { name: "ChatGPT / OpenAI", role: "Primary creative director and scriptwriter. Produces campaign concepts, scripts, timing, hooks, calls to action, scene direction and quality reviews. In-app API execution is not yet connected.", status: "Primary role assigned", icon: WandSparkles },
  { name: "ElevenLabs", role: "Dedicated voice engine for natural narration, multi-speaker dialogue, accents and approved voice presets.", status: "Connection pending", icon: AudioLines },
  { name: "Music provider", role: "Original music, jingles and sound effects. Provider selection and commercial licensing review remain open.", status: "Provider selection pending", icon: Music2 },
  { name: "Video provider", role: "Video scenes, motion and visual production. Provider selection and rendering workflow remain open.", status: "Provider selection pending", icon: Clapperboard },
];

function CreativeStudioPage() {
  const { data: session } = useSession();
  const permitted = allows(session?.access, "admin.users");

  if (!permitted) {
    return (
      <AppShell>
        <main className="mx-auto max-w-3xl p-6 md:p-10">
          <div className="rounded-2xl border bg-card p-8 text-center">
            <LockKeyhole className="mx-auto h-8 w-8 text-muted-foreground" />
            <h1 className="mt-4 text-xl font-semibold">Access restricted</h1>
            <p className="mt-2 text-sm text-muted-foreground">Creative Intelligence is currently available to authorised system administrators only.</p>
          </div>
        </main>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <main className="mx-auto w-full max-w-7xl space-y-7 p-4 md:p-8">
        <section className="relative overflow-hidden rounded-2xl border border-slate-700 bg-gradient-to-br from-slate-950 via-[#102747] to-[#123d68] p-6 text-white shadow-xl md:p-9">
          <div className="pointer-events-none absolute -right-12 -top-16 h-64 w-64 rounded-full border border-white/10" />
          <div className="pointer-events-none absolute -right-2 -top-6 h-44 w-44 rounded-full border border-white/10" />
          <div className="relative z-10 max-w-3xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-cyan-200/20 bg-cyan-100/10 px-3 py-1 text-xs font-semibold tracking-wide text-cyan-100">
              <Sparkles className="h-3.5 w-3.5" /> KALEXI SYSTEM · CREATIVE INTELLIGENCE
            </div>
            <h1 className="mt-5 text-3xl font-semibold tracking-tight md:text-5xl">Create. Produce. Improve.</h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-200 md:text-base">
              One production workspace for Kalexi's advertisements, voices, music, videos, designs and campaigns, with AI-assisted quality improvement.
            </p>
            <div className="mt-6 flex flex-wrap gap-2 text-xs text-slate-200">
              <span className="rounded-lg border border-white/15 bg-white/10 px-3 py-2">Audio & voice</span>
              <span className="rounded-lg border border-white/15 bg-white/10 px-3 py-2">Music & sound</span>
              <span className="rounded-lg border border-white/15 bg-white/10 px-3 py-2">Video & design</span>
              <span className="rounded-lg border border-white/15 bg-white/10 px-3 py-2">Learning & campaigns</span>
            </div>
          </div>
        </section>

        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[
            { label: "Production modules", value: "08", note: "All planned modules registered", icon: Layers3 },
            { label: "Provider roles", value: "04", note: "Two providers still to be selected or connected", icon: Cloud },
            { label: "Activation model", value: "Controlled", note: "Release feature by feature", icon: CheckCircle2 },
            { label: "Learning approach", value: "Feedback-led", note: "Approved assets and real results", icon: BrainCircuit },
          ].map((item) => {
            const Icon = item.icon;
            return <div key={item.label} className="rounded-xl border bg-card p-4">
              <div className="flex items-center justify-between"><p className="text-xs font-medium text-muted-foreground">{item.label}</p><Icon className="h-4 w-4 text-primary" /></div>
              <p className="mt-2 text-2xl font-semibold">{item.value}</p>
              <p className="mt-1 text-xs text-muted-foreground">{item.note}</p>
            </div>;
          })}
        </section>

        <section className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div><p className="text-xs font-semibold uppercase tracking-widest text-primary">Production workspace</p><h2 className="mt-1 text-xl font-semibold">All creative modules</h2><p className="mt-1 text-sm text-muted-foreground">Modules are visible now. Each production capability will be activated only after its provider, security and quality checks pass.</p></div>
            <span className="rounded-full border bg-muted px-3 py-1 text-xs font-medium">Feature-by-feature release</span>
          </div>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            {modules.map((item) => {
              const Icon = item.icon;
              return <article key={item.title} className="flex min-h-52 flex-col rounded-xl border bg-card p-4 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary"><Icon className="h-5 w-5" /></span>
                  <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300">Under development</span>
                </div>
                <h3 className="mt-4 font-semibold">{item.title}</h3>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">{item.detail}</p>
                <div className="mt-3 rounded-lg bg-muted/60 p-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Output</p>
                  <p className="mt-1 text-xs leading-5">{item.output}</p>
                  <p className="mt-3 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Activation requirements</p>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">{item.requires}</p>
                </div>
                <div className="mt-4 flex items-center justify-between border-t pt-3">
                  <span className="text-[11px] text-muted-foreground">{item.phase}</span>
                  <span className="text-[11px] font-medium text-muted-foreground">Not activated</span>
                </div>
              </article>;
            })}
          </div>
        </section>

        <section className="rounded-xl border border-primary/20 bg-primary/5 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><p className="text-xs font-semibold uppercase tracking-widest text-primary">First release</p><h2 className="mt-1 text-xl font-semibold">Phase 1 · Voice and audio advertisements</h2></div>
            <span className="rounded-full border bg-background px-3 py-1 text-xs font-medium">Under development</span>
          </div>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">The first release will focus on producing complete, reviewable audio adverts. ChatGPT/OpenAI remains responsible for the creative thinking and scriptwriting; ElevenLabs handles voice production. The system must not advertise a working generator until the secure integrations are connected and tested.</p>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <div className="rounded-lg border bg-card p-4">
              <h3 className="text-sm font-semibold">Voice Studio acceptance checks</h3>
              <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-5 text-muted-foreground">
                <li>Connect ElevenLabs to the Kalexi System Vercel project.</li>
                <li>Load voice catalogue and preview voices before selection.</li>
                <li>Save approved presets with voice ID, accent and delivery notes.</li>
                <li>Require documented permission before cloning or imitating a real person's voice.</li>
                <li>Store generated audio privately with owner, date and usage history.</li>
              </ul>
            </div>
            <div className="rounded-lg border bg-card p-4">
              <h3 className="text-sm font-semibold">Audio Advertisement acceptance checks</h3>
              <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-5 text-muted-foreground">
                <li>Generate a structured brief and timed script with ChatGPT/OpenAI.</li>
                <li>Support multiple speakers, language, tone and duration targets.</li>
                <li>Generate voice tracks, then mix only approved/licensed music and effects.</li>
                <li>Preview, regenerate a selected track and export MP3/WAV.</li>
                <li>Require human approval before downloading a final campaign master or publishing.</li>
              </ul>
            </div>
          </div>
        </section>

        <section className="grid gap-4 xl:grid-cols-[1.2fr_0.8fr]">
          <div className="rounded-xl border bg-card p-5">
            <div className="flex items-center gap-2"><Cloud className="h-5 w-5 text-primary" /><h2 className="font-semibold">AI provider hub</h2></div>
            <p className="mt-1 text-sm text-muted-foreground">ChatGPT is the creative director and scriptwriter. ElevenLabs is the dedicated voice engine. Use Vercel AI Gateway with deployment OIDC where supported; otherwise use secure server-side provider credentials. Never expose keys in browser code.</p>
            <div className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0"><p className="text-sm font-semibold">Connect ElevenLabs to this Vercel project</p><p className="mt-1 text-xs leading-5 text-muted-foreground">The marketplace connection securely provisions ELEVENLABS_API_KEY. Choose the Kalexi System project during setup, then redeploy. Never paste the key into chat or source code.</p></div>
                <a className="inline-flex shrink-0 items-center rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90" href="https://vercel.com/marketplace/elevenlabs" target="_blank" rel="noreferrer">Connect ElevenLabs</a>
              </div>
            </div>
            <div className="mt-4 divide-y">
              {providers.map((provider) => {
                const Icon = provider.icon;
                return <div key={provider.name} className="flex items-center gap-3 py-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-muted"><Icon className="h-4 w-4" /></span>
                  <div className="min-w-0 flex-1"><p className="text-sm font-medium">{provider.name}</p><p className="text-xs text-muted-foreground">{provider.role}</p></div>
                  <span className="shrink-0 rounded-full border px-2 py-1 text-[10px] font-medium text-muted-foreground">{provider.status}</span>
                </div>;
              })}
            </div>
          </div>
          <div className="rounded-xl border bg-card p-5">
            <div className="flex items-center gap-2"><BrainCircuit className="h-5 w-5 text-primary" /><h2 className="font-semibold">How the learning centre will improve ads</h2></div>
            <ol className="mt-4 space-y-3 text-sm">
              <li className="flex gap-3"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary">1</span><span><b>Review previous adverts.</b><span className="block text-xs text-muted-foreground">Analyse scripts, pacing, clarity, voice choice and sound balance.</span></span></li>
              <li className="flex gap-3"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary">2</span><span><b>Record human feedback.</b><span className="block text-xs text-muted-foreground">Keep approved edits, ratings and reasons for changes.</span></span></li>
              <li className="flex gap-3"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary">3</span><span><b>Compare campaign results.</b><span className="block text-xs text-muted-foreground">Use available views, enquiries, engagement and conversion data.</span></span></li>
              <li className="flex gap-3"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary">4</span><span><b>Recommend improvements.</b><span className="block text-xs text-muted-foreground">Suggest stronger openings, clearer offers and better creative choices.</span></span></li>
            </ol>
            <div className="mt-4 rounded-lg border border-blue-500/20 bg-blue-500/5 p-3 text-xs leading-5 text-muted-foreground">
              Learning will use authorised Kalexi materials and approved feedback. It will not silently train external models on private company files or copy competitors' adverts.
            </div>
          </div>
        </section>

        <section className="rounded-xl border bg-card p-5">
          <div className="flex items-center gap-2"><FileAudio className="h-5 w-5 text-primary" /><h2 className="font-semibold">Kalexi brand defaults</h2></div>
          <p className="mt-1 text-sm text-muted-foreground">Future productions will use the approved Brand Centre identity, current company details and verified service descriptions.</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg bg-muted/60 p-3"><p className="text-xs text-muted-foreground">Company website</p><a className="mt-1 block text-sm font-semibold text-primary underline-offset-4 hover:underline" href="https://kalexibrokerage.com" target="_blank" rel="noreferrer">kalexibrokerage.com</a></div>
            <div className="rounded-lg bg-muted/60 p-3"><p className="text-xs text-muted-foreground">Kalexi System</p><a className="mt-1 block text-sm font-semibold text-primary underline-offset-4 hover:underline" href="https://kalexisystem-1.vercel.app/" target="_blank" rel="noreferrer">Open system</a></div>
          </div>
          <p className="mt-4 text-xs text-muted-foreground">Brand line: "You grow, we grow." · Production rights and music licences will be checked before export or publication.</p>
        </section>

        <section className="rounded-xl border border-dashed bg-muted/20 p-5">
          <div className="flex items-center gap-2"><LockKeyhole className="h-4 w-4 text-muted-foreground" /><h2 className="text-sm font-semibold">Activation and security policy</h2></div>
          <p className="mt-2 text-xs leading-5 text-muted-foreground">No generation button is enabled until the relevant provider integration, server-side secret storage, usage limits, permission checks, storage policies, commercial licensing and output validation are implemented. Voice cloning will require documented permission from the voice owner.</p>
        </section>
      </main>
    </AppShell>
  );
}
