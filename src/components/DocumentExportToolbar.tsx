import { useState } from "react";
import html2canvas from "html2canvas-pro";
import { jsPDF } from "jspdf";
import { Download, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

function safeFilename(value: string) {
  return value.replace(/[^a-zA-Z0-9-_]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70) || "Kalexi-document";
}

function resolveColor(value: string) {
  if (!value || !/(oklch|oklab|color\()/.test(value)) return value;
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return value;
  ctx.fillStyle = "#000";
  ctx.fillStyle = value;
  return ctx.fillStyle || value;
}

export function DocumentExportToolbar() {
  const [busy, setBusy] = useState(false);

  async function exportPdf(mode: "download" | "print" = "download") {
    if (busy) return;
    const roots = Array.from(document.querySelectorAll<HTMLElement>(".document-print-root"));
    const target = roots.find((node) => {
      const style = window.getComputedStyle(node);
      return style.display !== "none" && style.visibility !== "hidden" && node.getClientRects().length > 0;
    }) ?? roots[0];

    if (!target) {
      toast.error("This screen has no document content marked for PDF export.");
      return;
    }

    const restore: Array<() => void> = [];
    const reveal = (node: HTMLElement) => {
      const oldStyle = node.getAttribute("style");
      const oldHidden = node.hasAttribute("hidden");
      const oldClass = node.className;
      node.removeAttribute("hidden");
      node.classList.remove("hidden");
      if (node === target) {
        node.style.setProperty("display", "block", "important");
        node.style.setProperty("visibility", "visible", "important");
        node.style.setProperty("position", "fixed", "important");
        node.style.setProperty("left", "-100000px", "important");
        node.style.setProperty("top", "0", "important");
        node.style.setProperty("z-index", "-1", "important");
        node.style.setProperty("opacity", "1", "important");
        node.style.setProperty("overflow", "visible", "important");
        node.style.setProperty("height", "auto", "important");
        node.style.setProperty("max-height", "none", "important");
        node.style.setProperty("width", "794px", "important");
      }
      restore.push(() => {
        if (oldStyle === null) node.removeAttribute("style");
        else node.setAttribute("style", oldStyle);
        if (oldHidden) node.setAttribute("hidden", "");
        node.className = oldClass;
      });
    };

    const printWindow = mode === "print" ? window.open("about:blank", "_blank") : null;
    if (mode === "print" && !printWindow) {
      toast.error("Allow pop-ups for Kalexi to open the print-ready PDF.");
      return;
    }

    setBusy(true);
    const toastId = toast.loading("Preparing the actual document PDF...");
    try {
      const ancestors: HTMLElement[] = [];
      let parent = target.parentElement;
      while (parent && parent !== document.body) { ancestors.unshift(parent); parent = parent.parentElement; }
      ancestors.forEach(reveal);
      reveal(target);
      target.querySelectorAll<HTMLElement>(".hidden,[hidden]").forEach(reveal);
      await document.fonts.ready;
      const images = Array.from(target.querySelectorAll("img"));
      await Promise.all(images.map(async (img) => {
        if (img.complete && img.naturalWidth > 0) return;
        if (typeof img.decode === "function") {
          try { await img.decode(); } catch { /* Keep the document even if an optional image is unavailable. */ }
        } else {
          await new Promise<void>((resolve) => {
            img.addEventListener("load", () => resolve(), { once: true });
            img.addEventListener("error", () => resolve(), { once: true });
          });
        }
      }));

      const width = Math.max(target.scrollWidth, target.clientWidth, 794);
      const height = Math.max(target.scrollHeight, target.clientHeight);
      if (height < 20) throw new Error("The document content is empty. Wait for it to finish loading and retry.");

      const canvas = await html2canvas(target, {
        scale: Math.min(2, Math.max(1, 1800 / width)),
        useCORS: true,
        allowTaint: false,
        backgroundColor: "#ffffff",
        logging: false,
        imageTimeout: 20000,
        width,
        height,
        windowWidth: width,
        scrollX: 0,
        scrollY: 0,
        onclone: (clonedDocument) => {
          const clonedTarget = clonedDocument.querySelector<HTMLElement>(".document-print-root");
          if (!clonedTarget) return;
          clonedTarget.removeAttribute("hidden");
          clonedTarget.classList.remove("hidden");
          clonedTarget.querySelectorAll<HTMLElement>(".hidden,[hidden]").forEach((el) => {
            el.removeAttribute("hidden");
            el.classList.remove("hidden");
            el.style.setProperty("display", "block", "important");
            el.style.setProperty("visibility", "visible", "important");
          });
          Object.assign(clonedTarget.style, {
            display: "block",
            visibility: "visible",
            position: "static",
            left: "auto",
            top: "auto",
            opacity: "1",
            overflow: "visible",
            height: "auto",
            maxHeight: "none",
            width: width + "px",
            maxWidth: "none",
            backgroundColor: "#ffffff",
          });
          let wrapper = clonedTarget.parentElement;
          while (wrapper && wrapper !== clonedDocument.body) {
            wrapper.style.setProperty("overflow", "visible", "important");
            wrapper.style.setProperty("max-height", "none", "important");
            wrapper.style.setProperty("height", "auto", "important");
            wrapper = wrapper.parentElement;
          }
          clonedDocument.querySelectorAll<HTMLElement>(".no-print,[data-pdf-ignore]").forEach((el) => {
            el.style.setProperty("display", "none", "important");
          });
          clonedDocument.querySelectorAll<HTMLElement>("*").forEach((el) => {
            const computed = clonedDocument.defaultView?.getComputedStyle(el);
            if (!computed) return;
            for (const property of ["color", "background-color", "border-color", "outline-color", "text-decoration-color"]) {
              const value = computed.getPropertyValue(property);
              if (/(oklch|oklab|color\()/.test(value)) {
                const resolved = resolveColor(value);
                if (resolved) el.style.setProperty(property, resolved, "important");
              }
            }
            if (computed.overflowY === "auto" || computed.overflowY === "scroll") {
              el.style.setProperty("height", "auto", "important");
              el.style.setProperty("max-height", "none", "important");
              el.style.setProperty("overflow", "visible", "important");
            }
          });
        },
      });
      if (!canvas.width || !canvas.height) throw new Error("The document could not be rendered. Refresh the page and retry.");

      const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
      const pageWidth = 210;
      const pageHeightPx = Math.floor(canvas.width * (297 / pageWidth));
      const pageCanvas = document.createElement("canvas");
      const context = pageCanvas.getContext("2d");
      if (!context) throw new Error("Your browser could not prepare the PDF pages.");
      pageCanvas.width = canvas.width;
      const pageCount = Math.ceil(canvas.height / pageHeightPx);
      for (let page = 0; page < pageCount; page++) {
        const sourceY = page * pageHeightPx;
        const sliceHeight = Math.min(pageHeightPx, canvas.height - sourceY);
        pageCanvas.height = sliceHeight;
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
        context.drawImage(canvas, 0, sourceY, canvas.width, sliceHeight, 0, 0, canvas.width, sliceHeight);
        if (page > 0) pdf.addPage("a4", "portrait");
        pdf.addImage(pageCanvas.toDataURL("image/jpeg", 0.94), "JPEG", 0, 0, pageWidth, (sliceHeight / canvas.width) * pageWidth, undefined, "FAST");
      }

      const heading = target.querySelector("h1")?.textContent?.trim() || target.querySelector("h2")?.textContent?.trim() || document.title || "Kalexi-document";
      const filename = safeFilename(heading) + "-" + new Date().toISOString().slice(0, 10) + ".pdf";
      if (mode === "print" && printWindow) {
        printWindow.location.href = String(pdf.output("bloburl"));
        toast.success("The document PDF is open in a new tab. You can print or save it there.", { id: toastId });
      } else {
        pdf.save(filename);
        toast.success("PDF downloaded successfully (" + pageCount + " page" + (pageCount === 1 ? "" : "s") + ").", { id: toastId });
      }
      canvas.width = 0;
      pageCanvas.width = 0;
    } catch (error) {
      console.error("[Kalexi PDF export]", error);
      printWindow?.close();
      toast.error(error instanceof Error ? error.message : "PDF export failed. Retry the document.", { id: toastId });
    } finally {
      restore.reverse().forEach((fn) => fn());
      setBusy(false);
    }
  }

  return (
    <div className="no-print flex flex-wrap items-center gap-2" data-pdf-ignore>
      <Button type="button" variant="outline" size="sm" onClick={() => void exportPdf("print")} disabled={busy}>
        <Printer className="mr-2 h-4 w-4" />Print
      </Button>
      <Button type="button" size="sm" onClick={() => void exportPdf("download")} disabled={busy}>
        <Download className="mr-2 h-4 w-4" />{busy ? "Preparing PDF..." : "Download PDF"}
      </Button>
    </div>
  );
}
