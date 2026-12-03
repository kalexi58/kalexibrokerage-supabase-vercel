import { mkdir, readFile } from "node:fs/promises";
import sharp from "sharp";

const source = await readFile("public/kalexi-app-icon.svg");
await mkdir("assets", { recursive: true });
await sharp(source, { density: 300 })
  .resize(1024, 1024, { fit: "contain" })
  .png()
  .toFile("assets/icon-only.png");
console.log("Generated 1024x1024 Kalexi launcher icon from public/kalexi-app-icon.svg");
