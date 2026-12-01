import puppeteer from "puppeteer-core";
import fs from "fs";
const [, , dir] = process.argv;
const icon = fs.readFileSync(`${dir}/icon.svg`, "utf8");
const browser = await puppeteer.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: "new" });
const page = await browser.newPage();
const shot = async (name, w, h, html) => {
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
  await page.setContent(`<html><body style="margin:0;background:transparent">${html}</body></html>`);
  await page.screenshot({ path: `${dir}/${name}.png`, omitBackground: true });
};
const iconHtml = (s) => `<div style="width:${s}px;height:${s}px">${icon.replace("<svg ", `<svg width="${s}" height="${s}" `)}</div>`;
const logoHtml = (h, color) => {
  const k = h / 128;
  return `<div style="display:flex;align-items:center;height:${h}px;width:${Math.round(387 * k)}px;font-family:Roboto,'Helvetica Neue',Arial,sans-serif;color:${color}">
    <div style="width:${118 * k}px;height:${118 * k}px;margin:0 ${16 * k}px 0 ${5 * k}px">${icon.replace("<svg ", `<svg width="${118 * k}" height="${118 * k}" `)}</div>
    <div style="line-height:1.08"><div style="font-size:${40 * k}px;font-weight:700;letter-spacing:-.5px;white-space:nowrap">Digital Twin</div><div style="font-size:${25 * k}px;font-weight:400;white-space:nowrap">for Home Assistant</div></div></div>`;
};
await shot("icon", 256, 256, iconHtml(256));
await shot("icon@2x", 512, 512, iconHtml(512));
await shot("logo", 387, 128, logoHtml(128, "#2b2b2b"));
await shot("logo@2x", 774, 256, logoHtml(256, "#2b2b2b"));
await shot("dark_logo", 387, 128, logoHtml(128, "#ffffff"));
await shot("dark_logo@2x", 774, 256, logoHtml(256, "#ffffff"));
await browser.close();
