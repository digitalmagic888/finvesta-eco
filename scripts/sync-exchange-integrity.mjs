// Run after editing app.js or presale.html.txt. The static export copies
// both files verbatim. Keep their URL versions and integrity values in sync.
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

const root = new URL("../public/exchange/", import.meta.url);
const index = new URL("index.html", root);
let html = readFileSync(index, "utf8");
for (const file of ["app.js", "presale.html.txt"]) {
  const hash = createHash("sha256").update(readFileSync(new URL(file, root))).digest();
  const path = file.replaceAll(".", "\\.");
  const ref = new RegExp("(/exchange/" + path + "\\?v=)[0-9a-f]{12}([\\s\\S]{0,160}?integrity[=:]['\"]sha256-)[A-Za-z0-9+/]{43}=", "g");
  if (html.match(ref)?.length !== 1) throw new Error("Expected one pinned reference to " + file);
  html = html.replace(ref, (_, url, attr) =>
    url + hash.toString("hex").slice(0, 12) + attr + hash.toString("base64"));
}
writeFileSync(index, html);
