import fs from "node:fs";
import path from "node:path";

const lines = [
  "LICENCE CERTIFICATE",
  "Company name: Northwind Logistics Limited",
  "Trading address: 14 Harbor Road, London, E1 2AB",
  "Licence number: NL-20418",
  "Issue date: 2019-06-01",
  "Expiry date: 2026-11-30",
  "Licensing authority: Metro Trade Authority",
  "The licence holder must notify the Metro Trade Authority of any change of address within 14 days.",
];

const commands = ["BT", "/F1 12 Tf", "72 740 Td"];
lines.forEach((line, index) => {
  if (index > 0) commands.push("0 -22 Td");
  commands.push(`(${line.replace(/[()\\]/g, "")}) Tj`);
});
commands.push("ET");
const stream = commands.join("\n");

const objects = [
  "<< /Type /Catalog /Pages 2 0 R >>",
  "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
  "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
  `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
  "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
];

let body = "%PDF-1.4\n";
const offsets = [0];
objects.forEach((object, index) => {
  offsets.push(Buffer.byteLength(body));
  body += `${index + 1} 0 obj\n${object}\nendobj\n`;
});
const xref = Buffer.byteLength(body);
body += `xref\n0 ${objects.length + 1}\n`;
body += "0000000000 65535 f \n";
for (let i = 1; i < offsets.length; i += 1) {
  body += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
}
body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;

const destination = path.resolve(process.cwd(), "../samples/licence-certificate.pdf");
fs.mkdirSync(path.dirname(destination), { recursive: true });
fs.writeFileSync(destination, body);
console.log(destination);
