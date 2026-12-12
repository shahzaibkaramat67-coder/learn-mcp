import fs from "node:fs";

const secret = process.env.EVAL_SECRET;

if (!secret) {
  console.error("EVAL_SECRET is missing. Check your local .dev.vars file.");
  process.exit(1);
}

const dataset = JSON.parse(
  fs.readFileSync("evals/retrieval.json", "utf8").replace(/^\uFEFF/, ""),
);

const response = await fetch("http://127.0.0.1:8790/", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: `Bearer ${secret}`,
  },
  body: JSON.stringify(dataset),
});

const responseText = await response.text();

let report;

try {
  report = JSON.parse(responseText);
} catch {
  console.error("Evaluator returned a non-JSON response:");
  console.error(responseText);
  process.exit(1);
}

console.log("\n========== RETRIEVAL EVALUATION ==========");
console.log(JSON.stringify(report, null, 2));

if (!response.ok || report.passed !== true) {
  console.error("\nRETRIEVAL EVALUATION: FAIL");
  process.exit(1);
}

console.log("\nRETRIEVAL EVALUATION: PASS");
