import { createFileRoute, useParams } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Building2, ChevronLeft, ChevronRight, Download, Share2 } from "lucide-react";
import { toast } from "sonner";
import { KalexiMark } from "@/components/KalexiMark";
import { Button } from "@/components/ui/button";
import { brandPropertyPhoto } from "@/lib/media-branding";
import { formatMoney, titleCase } from "@/lib/records";

export const Route = createFileRoute("/share/$token")({
  head: () => ({ meta: [
    { title: "Property Viewing | Kalexi Brokerage Ltd" },
    { name: "description", content: "View verified property details and branded photos shared by Kalexi Brokerage Ltd." },
    { name: "robots", content: "noindex,nofollow" },
  ] }),
  component: SharedPropertyPage,
});

type SharedMedia = { id: string; name: string; mimeType: string; url: string };
type SharedData = {
  property: {
    id: string; reference: string; name: string; category: string; description: string | null;
    location: string; askingPrice: number | null; currency: string | null;
    bedrooms: number | null; bathrooms: number | null; rooms: number | null;
  };
  media: SharedMedia[];
  expiresAt: string;
};

function SharedPropertyPage() {
  const { token } = useParams({ from: "/share/$token" });
  const [active, setActive] = useState(0);
  const [downloading, setDownloading] = useState(false);
  const query = useQuery({
    queryKey: ["shared-property", token],
    queryFn: async (): Promise<SharedData> => {
      const response = await fetch("/api/property-share?token=" + encodeURIComponent(token), { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "This property link is unavailable.");
      return result;
    },
    retry: false,
  });
  const data = query.data;
  const property = data?.property;
  const media = data?.media ?? [];
  const current = media[active];

  async function download(item: SharedMedia) {
    if (!item.mimeType.startsWith("image/")) {
      const response = await fetch(item.url);
      if (!response.ok) throw new Error("The video could not be downloaded.");
      const blob = await response.blob();
      saveBlob(blob, item.name);
      return;
    }
    const response = await fetch(item.url);
    if (!response.ok) throw new Error("The photo could not be downloaded.");
    const blob = await response.blob();
    const source = new File([blob], item.name || "property-photo.jpg", { type: blob.type || item.mimeType });
    const branded = await brandPropertyPhoto(source);
    saveBlob(branded, branded.name);
  }

  function saveBlob(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = name || "kalexi-property-media";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  async function downloadAll() {
    setDownloading(true);
    try {
      for (const item of media.filter((entry) => entry.mimeType.startsWith("image/"))) await download(item);
      toast.success("Branded property photos downloaded.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Download failed.");
    } finally { setDownloading(false); }
  }

  async function share() {
    const url = window.location.href;
    const text = property ? `${property.name} | ${property.location} | ${property.askingPrice == null ? "Price on request" : formatMoney(Number(property.askingPrice), property.currency || "UGX")}\nKALEXI BROKERAGE LIMITED\n${url}` : url;
    try {
      if (navigator.share) await navigator.share({ title: property?.name || "Kalexi property", text, url });
      else { await navigator.clipboard.writeText(text); toast.success("Viewing link copied."); }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) toast.error("The link could not be shared.");
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      <header className="flex items-center justify-between border-b bg-white px-4 py-4 sm:px-8">
        <div className="flex items-center gap-3"><KalexiMark className="h-10 w-10" /><div><p className="font-semibold tracking-wide">KALEXI BROKERAGE LIMITED</p><p className="text-[10px] uppercase tracking-[0.18em] text-slate-500">Verified property viewing</p></div></div>
        <Button size="sm" variant="outline" onClick={() => void share()}><Share2 className="mr-2 h-4 w-4" />Share</Button>
      </header>
      <div className="mx-auto max-w-5xl space-y-5 px-4 py-6 sm:px-6">
        {query.isLoading ? <p className="rounded-xl border bg-white p-8 text-center text-sm text-slate-500">Loading property…</p> :
        query.isError || !property ? <p className="rounded-xl border bg-white p-8 text-center text-sm text-slate-600">{query.error instanceof Error ? query.error.message : "This property link is unavailable."}</p> : (
          <>
            <section className="overflow-hidden rounded-xl border bg-white shadow-sm">
              <div className="relative flex h-[280px] items-center justify-center bg-slate-950 sm:h-[480px]"
                onTouchStart={(event) => { (event.currentTarget as HTMLDivElement).dataset.touchX = String(event.touches[0]?.clientX ?? 0); }}
                onTouchEnd={(event) => {
                  const start = Number((event.currentTarget as HTMLDivElement).dataset.touchX || 0);
                  const delta = (event.changedTouches[0]?.clientX ?? start) - start;
                  if (Math.abs(delta) > 45 && media.length > 1) setActive((index) => (index + (delta < 0 ? 1 : -1) + media.length) % media.length);
                }}>
                {current ? current.mimeType.startsWith("video/") ? <video key={current.id} src={current.url} controls playsInline className="h-full w-full object-contain" /> :
                  <img key={current.id} src={current.url} alt={current.name} className="h-full w-full object-contain" /> :
                  <div className="text-center text-slate-400"><Building2 className="mx-auto h-14 w-14" /><p className="mt-2 text-sm">No property photos available</p></div>}
                {media.length > 1 ? <>
                  <button aria-label="Previous photo" onClick={() => setActive((index) => (index - 1 + media.length) % media.length)} className="absolute left-3 top-1/2 rounded-full bg-black/60 p-2 text-white"><ChevronLeft /></button>
                  <button aria-label="Next photo" onClick={() => setActive((index) => (index + 1) % media.length)} className="absolute right-3 top-1/2 rounded-full bg-black/60 p-2 text-white"><ChevronRight /></button>
                  <span className="absolute bottom-3 right-3 rounded-full bg-black/60 px-3 py-1 text-xs text-white">{active + 1} / {media.length}</span>
                </> : null}
              </div>
              {media.length > 1 ? <div className="flex gap-2 overflow-x-auto p-3">{media.map((item, index) => <button key={item.id} onClick={() => setActive(index)} className={`h-16 w-20 shrink-0 overflow-hidden rounded border-2 ${index === active ? "border-blue-600" : "border-transparent"}`}>{item.mimeType.startsWith("image/") ? <img src={item.url} alt={item.name} className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center bg-slate-100 text-xs">Video</span>}</button>)}</div> : null}
            </section>
            <section className="rounded-xl border bg-white p-5 shadow-sm sm:p-7">
              <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-semibold text-blue-700">{property.reference} · VERIFIED LISTING</p><h1 className="mt-1 text-2xl font-semibold">{property.name}</h1><p className="mt-2 text-sm text-slate-500">{property.location}</p></div><p className="text-lg font-semibold text-blue-800">{property.askingPrice == null ? "Price on request" : formatMoney(Number(property.askingPrice), property.currency || "UGX")}</p></div>
              <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">{[["Property type",titleCase(property.category)],["Bedrooms",property.bedrooms ?? "—"],["Bathrooms",property.bathrooms ?? "—"],["Rooms",property.rooms ?? "—"]].map(([label,value]) => <div key={label} className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 text-sm font-semibold">{value}</p></div>)}</div>
              {property.description ? <div className="mt-5"><h2 className="font-semibold">Description</h2><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-600">{property.description}</p></div> : null}
              <div className="mt-6 flex flex-wrap gap-2"><Button onClick={() => void share()}><Share2 className="mr-2 h-4 w-4" />Share property link</Button><Button variant="outline" disabled={downloading || !media.some((item) => item.mimeType.startsWith("image/"))} onClick={() => void downloadAll()}><Download className="mr-2 h-4 w-4" />{downloading ? "Preparing…" : "Download branded photos"}</Button></div>
              <p className="mt-4 border-t pt-4 text-xs text-slate-500">Shared by Kalexi Brokerage Limited. Photos downloaded from this page include the company logo, watermark, website and email. Contact Kalexi to arrange an inspection.</p>
            </section>
          </>
        )}
      </div>
    </main>
  );
}
