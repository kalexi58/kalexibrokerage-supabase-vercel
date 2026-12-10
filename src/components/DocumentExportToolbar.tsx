import { useState } from "react";
import html2canvas from "html2canvas-pro";
import { jsPDF } from "jspdf";
import { Download, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

function safeFilename(value: string) {
  return value
    .replace(/[^a-zA-Z0-9-_]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 70) || "Kalexi-document";
}

function rgbFromComputedColor(value: string) {
  if (!value || !(value.includes("oklch") || value.includes("oklab") || value.includes("color("))) return value;
  const probe = document.createElement("canvas").getContext("2d");
  if (!probe) return value;
  probe.fillStyle = "#000";
  probe.fillStyle = value;
  return probe.fillStyle || value;
}

export function DocumentExportToolbar() {
  const [busy, setBusy] = useState(false);

  async function downloadPdf(mode: "download" | "print" = "download") {
    if (busy) return;
    const printRoots = Array.from(
      document.querySelectorAll<HTMLElement>(".document-print-root"),
    );
    const target =
      printRoots.find((root) => {
        const style = window.getComputedStyle(root);
        return style.display !== "none" && style.visibility !== "hidden" && root.getClientRects().length > 0;
      }) ??
      document.querySelector<HTMLElement>("main.workspace-main");

    if (!target) {
      toast.error("No printable document or page content was found.");
      return;
    }

    const printWindow = mode === "print" ? window.open("about:blank", "_blank") : null;
    if (mode === "print" && !printWindow) {
      toast.error("Your browser blocked the print window. Allow pop-ups for Kalexi and try again.");
      return;
    }

    setBusy(true);
    const toastId = toast.loading("Preparing your PDF...");
    try {
      await document.fonts.ready;

      const width = Math.max(target.scrollWidth, target.clientWidth, 320);
      const height = Math.max(target.scrollHeight, target.clientHeight);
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
        ignoreElements: (element) =>
          element.classList?.contains("no-print") ||
          element.hasAttribute("data-pdf-ignore") ||
          element.getAttribute("aria-hidden") === "true",
        onclone: (clonedDocument) => {
          const clonedTarget =
            clonedDocument.querySelector<HTMLElement>(".document-print-root") ??
            clonedDocument.querySelector<HTMLElement>("main.workspace-main");
          if (clonedTarget) {
            clonedTarget.style.setProperty("height", height + "px", "important");
            clonedTarget.style.setProperty("min-height", height + "px", "important");
            clonedTarget.style.setProperty("max-height", "none", "important");
            clonedTarget.style.setProperty("overflow", "visible", "important");
            clonedTarget.style.setProperty("position", "static", "important");
            clonedTarget.style.setProperty("flex", "none", "important");
            clonedTarget.style.setProperty("width", width + "px", "important");
          }

          clonedDocument.querySelectorAll<HTMLElement>("*").forEach((element) => {
            const computed = clonedDocument.defaultView?.getComputedStyle(element);
            if (!computed) return;
            for (const property of ["color", "background-color", "border-color", "outline-color", "text-decoration-color"]) {
              const value = computed.getPropertyValue(property);
              if (value.includes("oklch") || value.includes("oklab") || value.includes("color(")) {
                const resolved = rgbFromComputedColor(value);
                if (resolved) element.style.setProperty(property, resolved, "important");
              }
            }
            if (computed.overflowY === "auto" || computed.overflowY === "scroll") {
              element.style.setProperty("height", "auto", "important");
              element.style.setProperty("max-height", "none", "important");
              element.style.setProperty("overflow", "visible", "important");
            }
            if (element.classList.contains("no-print") || element.hasAttribute("data-pdf-ignore")) {
              element.style.setProperty("display", "none", "important");
            }
          });
        },
      });

      if (!canvas.width || !canvas.height) {
        throw new Error("The page could not be captured. Refresh it and try again.");
      }

      const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
      const pageWidthMm = 210;
      const pageHeightMm = 297;
      const pageHeightPx = Math.floor(canvas.width * (pageHeightMm / pageWidthMm));
      const pageCanvas = document.createElement("canvas");
      const pageContext = pageCanvas.getContext("2d");
      if (!pageContext) throw new Error("Your browser could not prepare the PDF pages.");

      pageCanvas.width = canvas.width;
      const pageCount = Math.ceil(canvas.height / pageHeightPx);

      for (let page = 0; page < pageCount; page++) {
        const sourceY = page * pageHeightPx;
        const sliceHeight = Math.min(pageHeightPx, canvas.height - sourceY);
        pageCanvas.height = sliceHeight;
        pageContext.fillStyle = "#ffffff";
        pageContext.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
        pageContext.drawImage(canvas, 0, sourceY, canvas.width, sliceHeight, 0, 0, canvas.width, sliceHeight);

        if (page > 0) pdf.addPage("a4", "portrait");
        const image = pageCanvas.toDataURL("image/jpeg", 0.94);
        const renderedHeightMm = (sliceHeight / canvas.width) * pageWidthMm;
        pdf.addImage(image, "JPEG", 0, 0, pageWidthMm, renderedHeightMm, undefined, "FAST");
      }

      const heading =
        target.querySelector("h1")?.textContent?.trim() ||
        target.querySelector("h2")?.textContent?.trim() ||
        document.title ||
        "Kalexi-document";
      if (mode === "print" && printWindow) {
        printWindow.location.href = String(pdf.output("bloburl"));
        toast.success("Your print-ready document has opened in a new tab. Use the PDF viewer's print control.", { id: toastId });
      } else {
        pdf.save(`${safeFilename(heading)}-${new Date().toISOString().slice(0, 10)}.pdf`);
        toast.success(`PDF saved successfully (${pageCount} page${pageCount === 1 ? "" : "s"}).`, { id: toastId });
      }
      canvas.width = 0;
      canvas.height = 0;
      pageCanvas.width = 0;
      pageCanvas.height = 0;
    } catch (error) {
      console.error("[Kalexi PDF export]", error);
      printWindow?.close();
      toast.error(error instanceof Error ? error.message : "PDF export failed. Try downloading the document.", { id: toastId });
    } finally {
      setBusy(false);
    }
  }

  function printDocument() {
    void downloadPdf("print");
  }

  return (
    <div className="no-print mb-4 flex flex-wrap items-center justify-end gap-2" data-pdf-ignore>
      <Button type="button" variant="outline" size="sm" onClick={printDocument} disabled={busy}>
        <Printer className="mr-2 h-4 w-4" />
        Print
      </Button>
      <Button type="button" size="sm" onClick={downloadPdf} disabled={busy}>
        <Download className="mr-2 h-4 w-4" />
        {busy ? "Preparing PDF..." : "Download PDF"}
      </Button>
    </div>
  );
}
