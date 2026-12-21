import { getCompanyBranding } from "@/lib/brand.functions";

const COMPANY = "KALEXI BROKERAGE LIMITED";
const WEBSITE = "www.kalexibrokerage.com";
const EMAIL = "info@kalexibrokerage.com";

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("The company logo or photo could not be loaded for branding."));
    image.src = src;
  });
}

/** Permanently embeds Brand Center identity into public property photographs. */
export async function brandPropertyPhoto(file: File): Promise<File> {
  if (!file.type.startsWith("image/")) return file;
  const branding = await getCompanyBranding();
  if (!branding.logoUrl) {
    throw new Error("Set the company logo in Brand Center before uploading property photos.");
  }

  const sourceUrl = URL.createObjectURL(file);
  try {
    const [source, logo] = await Promise.all([loadImage(sourceUrl), loadImage(branding.logoUrl)]);
    const canvas = document.createElement("canvas");
    canvas.width = source.naturalWidth;
    canvas.height = source.naturalHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("This browser cannot prepare branded property photos.");

    const width = canvas.width;
    const height = canvas.height;
    const pad = Math.max(12, Math.round(width * 0.025));
    ctx.drawImage(source, 0, 0);

    const logoWidth = Math.min(Math.round(width * 0.16), Math.round(height * 0.22 * logo.naturalWidth / logo.naturalHeight));
    const logoHeight = logoWidth * logo.naturalHeight / logo.naturalWidth;
    ctx.save();
    ctx.globalAlpha = 0.78;
    ctx.drawImage(logo, width - pad - logoWidth, pad, logoWidth, logoHeight);
    ctx.restore();

    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.rotate(-Math.PI / 7);
    ctx.globalAlpha = 0.105;
    ctx.fillStyle = "#FFFFFF";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "700 " + Math.max(16, Math.round(width * 0.035)) + "px Arial, sans-serif";
    ctx.fillText(COMPANY, 0, 0, width * 0.82);
    ctx.restore();

    const footerHeight = Math.max(42, Math.round(height * 0.075));
    ctx.fillStyle = "rgba(10, 25, 45, 0.68)";
    ctx.fillRect(0, height - footerHeight, width, footerHeight);
    ctx.fillStyle = "#FFFFFF";
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    const fontSize = Math.max(10, Math.min(18, Math.round(footerHeight * 0.22)));
    ctx.font = "700 " + fontSize + "px Arial, sans-serif";
    ctx.fillText(COMPANY, pad, height - footerHeight * 0.67, width - pad * 2);
    ctx.font = Math.max(9, Math.round(fontSize * 0.78)) + "px Arial, sans-serif";
    ctx.fillText(WEBSITE + "  |  " + EMAIL, pad, height - footerHeight * 0.27, width - pad * 2);

    const outputType = ["image/jpeg", "image/png", "image/webp"].includes(file.type) ? file.type : "image/png";
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((result) => result ? resolve(result) : reject(new Error("The branded photo could not be encoded.")), outputType, 0.92);
    });
    const extension = outputType === "image/jpeg" ? ".jpg" : outputType === "image/webp" ? ".webp" : ".png";
    const name = file.name.replace(/\.(jpe?g|png|webp)$/i, "") + extension;
    return new File([blob], name, { type: outputType, lastModified: file.lastModified });
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
}
