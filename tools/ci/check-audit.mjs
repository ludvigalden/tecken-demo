// Fails on any high or critical advisory that `npm audit` reports, unless
// audit-exceptions.json names it with a reason and a last day. An exception
// also fails the check once that day has passed, or once the advisory is no
// longer reported, so that none outlives its cause.
// Usage: node tools/ci/check-audit.mjs [--self-test]
// --self-test runs the judgement on planted reports and exits 1 if a case
// that must fail passes (the negative control).
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// The npm CLI that ships with the running Node, not whatever `npm` the PATH
// resolves to.
const npmCli = join(
    process.execPath,
    "../../lib/node_modules/npm/bin/npm-cli.js",
);

const BLOCKING = new Set(["high", "critical"]);

/** Whether the text is a day that exists, written YYYY-MM-DD. */
function isDay(text) {
    const time = Date.parse(`${text}T00:00:00Z`);
    return (
        !Number.isNaN(time) &&
        new Date(time).toISOString().slice(0, 10) === text
    );
}

/** Returns the reasons the check fails; an empty list is a pass. */
function judge(report, exceptions, today) {
    const found = report?.vulnerabilities;
    const count = report?.metadata?.vulnerabilities;
    // A failed request has neither, and must not read as a clean report.
    if (!found || !count) {
        return ["npm audit gave no report"];
    }
    const advisories = new Map();
    for (const { via } of Object.values(found)) {
        for (const entry of via) {
            if (typeof entry === "object" && BLOCKING.has(entry.severity)) {
                const id = entry.url.split("/").at(-1);
                advisories.set(`${id} ${entry.name}`, entry);
            }
        }
    }
    const problems = [];
    if (advisories.size === 0 && count.high + count.critical > 0) {
        problems.push("high or critical findings with no advisory to name");
    }
    const excepted = new Set();
    for (const { advisory, package: name, reason, until } of exceptions) {
        const key = `${advisory} ${name}`;
        if (!reason || !isDay(until)) {
            problems.push(`${key}: an exception needs a reason and "until"`);
        } else if (today > until) {
            problems.push(`${key}: the exception ended ${until}`);
        } else if (!advisories.has(key)) {
            problems.push(`${key}: not reported, remove the exception`);
        } else {
            excepted.add(key);
        }
    }
    for (const [key, { severity, range }] of advisories) {
        if (!excepted.has(key)) {
            problems.push(`${key}: ${severity}, affects ${range}`);
        }
    }
    return problems;
}

function selfTest() {
    const report = {
        vulnerabilities: {
            a: {
                via: [
                    {
                        name: "a",
                        severity: "high",
                        url: "https://github.com/advisories/GHSA-a",
                        range: "<2",
                    },
                ],
            },
        },
        metadata: { vulnerabilities: { high: 1, critical: 0 } },
    };
    const ok = {
        advisory: "GHSA-a",
        package: "a",
        reason: "r",
        until: "2000-01-31",
    };
    const clean = {
        vulnerabilities: {},
        metadata: { vulnerabilities: { high: 0, critical: 0 } },
    };
    const cases = [
        ["clean report", clean, [], true],
        ["excepted", report, [ok], true],
        ["not excepted", report, [], false],
        ["other package", report, [{ ...ok, package: "b" }], false],
        ["no reason", report, [{ ...ok, reason: "" }], false],
        ["ended", report, [{ ...ok, until: "1999-12-31" }], false],
        ["no such day", report, [{ ...ok, until: "2000-02-30" }], false],
        ["stale", clean, [ok], false],
        ["no report", { error: {} }, [], false],
    ];
    const wrong = cases.filter(([, input, list, passes]) => {
        const passed = judge(input, list, "2000-01-01").length === 0;
        return passed !== passes;
    });
    for (const [name] of wrong) {
        console.error(`self-test: wrong verdict for "${name}"`);
    }
    console.log(`self-test: ${cases.length - wrong.length}/${cases.length}`);
    return wrong.length === 0;
}

function check() {
    const { stdout, stderr } = spawnSync(
        process.execPath,
        [npmCli, "audit", "--json"],
        {
            encoding: "utf8",
            maxBuffer: 64 * 1024 * 1024,
        },
    );
    let report;
    try {
        report = JSON.parse(stdout);
    } catch {
        console.error(stderr);
    }
    const exceptions = JSON.parse(
        readFileSync(new URL("audit-exceptions.json", import.meta.url), "utf8"),
    );
    const today = new Date().toISOString().slice(0, 10);
    const problems = judge(report, exceptions, today);
    for (const problem of problems) {
        console.error(problem);
    }
    if (problems.length === 0) {
        for (const e of exceptions) {
            console.log(
                `excepted until ${e.until}: ${e.advisory} ${e.package}: ${e.reason}`,
            );
        }
        console.log("no other high or critical advisory");
    }
    return problems.length === 0;
}

const passed = process.argv.includes("--self-test") ? selfTest() : check();
process.exitCode = passed ? 0 : 1;
