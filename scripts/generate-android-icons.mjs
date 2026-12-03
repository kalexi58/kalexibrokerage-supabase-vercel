import { mkdir } from "node:fs/promises";
import sharp from "sharp";

const brandIconUrl =
  process.env.KALEXI_BRAND_ICON_URL ??
  "https://kalexisystem-1.vercel.app/api/brand-icon";

const response = await fetch(brandIconUrl, {
  redirect: "follow",
  cache: "no-store",
  headers: {
    "Cache-Control": "no-cache, no-store, max-age=0",
    Pragma: "no-cache",
  },
});

if (!response.ok) {
  throw new Error(`Brand Centre icon request failed: HTTP ${response.status}`);
}

if (response.url.endsWith("/favicon.png")) {
  throw new Error(
    "Brand Centre has no company logo configured. Upload and save the logo in Brand Centre before building the Android app.",
  );
}

const contentType = response.headers.get("content-type") ?? "";
if (!contentType.startsWith("image/")) {
  throw new Error(
    `Brand Centre did not return an image (content-type: ${contentType || "missing"}).`,
  );
}

const source = Buffer.from(await response.arrayBuffer());
if (source.length < 100) {
  throw new Error("Brand Centre returned an empty or invalid logo image.");
}

await mkdir("assets", { recursive: true });

const logo = await sharp(source)
  .rotate()
  .resize(820, 820, {
    fit: "contain",
    background: { r: 0, g: 0, b: 0, alpha: 0 },
  })
  .png()
  .toBuffer();

await sharp({
  create: {
    width: 1024,
    height: 1024,
    channels: 4,
    background: { r: 0, g: 0, b: 0, alpha: 0 },
  },
})
  .composite([{ input: logo, gravity: "centre" }])
  .png()
  .toFile("assets/icon-only.png");

console.log(
  `Generated Android launcher icon from the current Brand Centre logo (${source.length} bytes).`,
);
