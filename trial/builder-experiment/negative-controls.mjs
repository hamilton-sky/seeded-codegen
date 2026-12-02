// The scorer must not give credit for nothing: wrong spec, a mutated reference, and the edit task's untouched spec.
import { readFileSync } from "node:fs";
import { score, editDiff } from "./score.mjs";
const J = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url), "utf8"));
const hd = J("../../examples/business/helpdesk.spec.json"), big = J("requests/big.reference.spec.json");
const pct = (r, s) => score(J(`requests/${r}.rubric.json`), s).pct;
console.log("helpdesk rubric on the big reference:", pct("helpdesk", big));
console.log("big rubric on the helpdesk reference:", pct("big", hd));
console.log("edit rubric on the unedited helpdesk:", pct("edit", hd));
const m = JSON.parse(JSON.stringify(hd));
m.resources[0].stateMachine.transitions.find((t) => t.name === "resolve").guards = [];
m.resources[0].permissions.actions.escalate = ["agent"];
m.resources[1].refs[0].whileParent = undefined;
console.log("helpdesk rubric with 3 facts broken (expect 35/38):", score(J("requests/helpdesk.rubric.json"), m).passed + "/38");
const e = JSON.parse(JSON.stringify(hd)); e.resources[1].fields[0].type = "integer"; e.jobs.pop();
console.log("unrelated changes detected:", editDiff(hd, e));
