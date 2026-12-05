import Link from "next/link";
import { Mic, Camera, MonitorPlay, Video, Library, AudioLines, ScanFace, Cast } from "lucide-react";
import { BRAND } from "@/lib/mock-data";
import { ContactForm } from "@/components/landing/contact-form";

const STEPS = [["Upload your character", "Add a portrait you own or have permission to use."], ["Add your voice", "Store a sample and pick a live voice provisioned on your account."], ["Connect camera and microphone", "Choose your devices in the browser Studio."], ["Start your live avatar", "Send the browser output to your calling apps through OBS."]];
const FEATURES = [
  [ScanFace, "Real-time portrait animation", "Requires setup", "Needs an external GPU worker. Not active by default."], [AudioLines, "Live voice conversion", "Available", "Streaming conversion through Resemble Live VC (account access required)."],
  [Camera, "Camera and microphone input", "Available", "Device selection, mute and clean shutdown in the browser."], [MonitorPlay, "Browser video and audio output", "Available", "Only the converted voice is played, never your raw microphone."],
  [Cast, "OBS integration", "Available", "Capture the Studio window and its audio in OBS."], [Video, "External call compatibility", "Depends on your setup", "Works where the app lets you pick a virtual camera and microphone."],
  [Library, "Character library", "Available", "Save and manage characters."], [Mic, "Voice management", "Available", "Upload, list and delete voice samples."],
] as const;
const USES = ["Virtual presentations", "Content creation", "Digital characters", "Streaming", "Creative video production", "Authorized character-based communication"];
const FAQ = [
  ["How does the AI avatar work?", "Your voice is converted in real time by a voice-conversion service, and a portrait-animation service (when configured) animates your character from your camera. The browser shows and plays the result."],
  ["Can I upload my own image?", "Yes, if you own it or have permission to use it."], ["Can I clone my own voice?", "You can store a sample you have permission to use. A voice only becomes live once your voice provider has provisioned it."],
  ["Can I use my webcam?", "Yes. The camera is accessed in your browser with your permission."], ["Does it work with WhatsApp or Telegram?", "Indirectly: if the app lets you choose a virtual camera and microphone (such as DroidCam via OBS), you can select them. We can't guarantee compatibility with any specific app."],
  ["Do I need OBS?", "To send output into other apps, yes (or similar capture software). The Studio itself runs in the browser."], ["What equipment do I need?", "A computer with a webcam, a microphone, wired headphones (to prevent feedback), and OBS with a virtual camera output for external calls."],
  ["Is my original camera feed shared?", "It stays in your browser unless you configure an animation worker, in which case frames go to that worker. Microphone audio is sent to the voice-conversion provider."], ["How are uploaded images and voice samples handled?", "They are stored under your account in the storage bucket configured by the operator, and you can delete them. Avatars and voices are AI-generated."],
];
const FOOT = [["About", "#about"], ["Features", "#features"], ["Contact", "#contact"], ["FAQ", "#faq"], ["Privacy Policy", "/privacy"], ["Terms of Service", "/terms"], ["Sign in", "/login"], ["Create account", "/signup"]];

export default function Landing() {
  const email = process.env.CONTACT_EMAIL;
  return (
    <div style={{ background: "radial-gradient(ellipse at top, rgba(99,102,241,.12), transparent 55%)" }}>
      <header className="sticky top-0 z-10 border-b border-neutral-900 bg-neutral-950/80 backdrop-blur"><nav className="mx-auto flex max-w-6xl items-center justify-between px-5 py-3 text-sm">
        <Link href="/" className="font-semibold">{BRAND}</Link>
        <div className="hidden gap-6 text-neutral-400 md:flex"><a href="#features">Features</a><a href="#how">How it works</a><a href="#obs">OBS</a><a href="#faq">FAQ</a><a href="#contact">Contact</a></div>
        <div className="flex items-center gap-2"><Link href="/login" className="px-3 text-neutral-300">Sign in</Link><Link href="/signup" className="btn-primary">Create Your Avatar</Link></div></nav></header>
      <section className="mx-auto grid max-w-6xl items-center gap-12 px-5 py-20 md:grid-cols-2">
        <div><h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">Your Identity. Reimagined in Real Time.</h1>
          <p className="mt-5 max-w-md text-neutral-400">Turn a portrait and your voice into a live AI avatar. Animate your character, transform your voice, and bring your digital identity into your video calls.</p>
          <div className="mt-8 flex flex-wrap gap-3"><Link href="/signup" className="btn-primary">Create Your Avatar</Link><a href="#how" className="btn-ghost">Explore How It Works</a></div></div>
        <div className="rounded-2xl border border-neutral-800 bg-neutral-900/60 p-3" aria-label="Illustration of the Studio">
          <div className="grid aspect-video place-items-center rounded-xl text-6xl font-semibold" style={{ background: "radial-gradient(circle at 50% 40%, hsl(250 55% 30%), #0a0a0a 75%)" }}>A</div>
          <div className="mt-3 grid grid-cols-3 gap-2 text-xs text-neutral-400"><span className="rounded-md bg-neutral-800 p-2">Character</span><span className="rounded-md bg-neutral-800 p-2">Voice</span><span className="rounded-md bg-neutral-800 p-2">Live controls</span></div>
          <p className="mt-2 text-center text-[11px] text-neutral-500">Illustration of the Studio layout</p></div>
      </section>
      <section id="how" className="mx-auto max-w-6xl px-5 py-16"><h2 className="mb-8 text-2xl font-semibold">How it works</h2>
        <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{STEPS.map(([t, d], i) => <li key={t} className="card"><span className="text-sm text-accent">0{i + 1}</span><p className="mt-2 font-medium">{t}</p><p className="mt-1 text-sm text-neutral-400">{d}</p></li>)}</ol></section>
      <section id="features" className="mx-auto max-w-6xl px-5 py-16"><h2 className="mb-8 text-2xl font-semibold">Features</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{FEATURES.map(([Icon, t, tag, d]) => <div key={t} className="card"><Icon size={18} className="text-accent" /><p className="mt-3 font-medium">{t}</p><p className="mt-1 text-sm text-neutral-400">{d}</p><span className="mt-3 inline-block rounded-full bg-neutral-800 px-2 py-0.5 text-xs text-neutral-300">{tag}</span></div>)}</div></section>
      <section id="about" className="mx-auto max-w-3xl px-5 py-16"><h2 className="mb-4 text-2xl font-semibold">About</h2>
        <p className="text-neutral-400">{BRAND} is a browser-based studio for personalized AI avatars. We built it so that creators, presenters and teams can use a character and a voice they are authorized to use, without installing heavy software: the browser produces the final video and converted voice, and standard tools like OBS carry it into other applications.</p></section>
      <section className="mx-auto max-w-6xl px-5 py-16"><h2 className="mb-6 text-2xl font-semibold">Use cases</h2>
        <div className="flex flex-wrap gap-2">{USES.map((u) => <span key={u} className="rounded-full border border-neutral-800 px-4 py-2 text-sm">{u}</span>)}</div>
        <p className="mt-4 text-sm text-neutral-500">Impersonating a real person without their permission, or using the product to deceive or defraud, is not allowed.</p></section>
      <section id="obs" className="mx-auto max-w-3xl px-5 py-16"><h2 className="mb-4 text-2xl font-semibold">OBS and calling apps</h2>
        <ol className="list-decimal space-y-2 pl-5 text-neutral-300">
          <li>Capture the Studio browser window in OBS. Animated video appears only when a compatible animation worker is configured.</li>
          <li>Use OBS Virtual Camera as the calling app&apos;s camera input.</li>
          <li>Route Studio playback to OBS or a virtual audio cable, then select that virtual device as the calling app&apos;s microphone.</li>
          <li>Test video and audio independently. Combined mode does not currently provide lip synchronization.</li>
        </ol>
        <p className="mt-3 text-sm text-neutral-500">Browsers cannot create system-wide virtual camera or microphone devices. Mock voice output is a test tone, and mock animation is a static portrait.</p>
      </section>
      <section id="faq" className="mx-auto max-w-3xl px-5 py-16"><h2 className="mb-6 text-2xl font-semibold">FAQ</h2>
        <div className="space-y-2">{FAQ.map(([q, a]) => <details key={q} className="card py-3"><summary className="cursor-pointer font-medium">{q}</summary><p className="mt-2 text-sm text-neutral-400">{a}</p></details>)}</div></section>
      <section id="contact" className="mx-auto max-w-xl px-5 py-16"><h2 className="mb-2 text-2xl font-semibold">Contact</h2>
        {email && <p className="mb-4 text-sm text-neutral-400">Or email <a className="text-accent" href={`mailto:${email}`}>{email}</a>.</p>}<ContactForm /></section>
      <footer className="border-t border-neutral-900 py-8 text-sm text-neutral-500"><div className="mx-auto flex max-w-6xl flex-wrap justify-between gap-4 px-5"><span>© {BRAND}</span>
        <div className="flex flex-wrap gap-5">{FOOT.map(([l, h]) => <Link key={l} href={h}>{l}</Link>)}</div></div></footer>
    </div>
  );
}
