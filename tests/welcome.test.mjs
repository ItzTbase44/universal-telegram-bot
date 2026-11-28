// Phase 5 tests: template validation and safe rendering.
import { checkTemplate, renderTemplate, MAX_TEMPLATE_LENGTH, PREVIEW_VALUES } from "./.template.mjs";

let pass = 0, fail = 0;
const check = (n, c, d = "") => { if (c) { pass++; console.log(`  PASS ${n}`); } else { fail++; console.log(`  FAIL ${n} ${d}`); } };

const member = (over = {}) => ({
  first_name: "Rahim", last_name: "Ahmed", username: "rahim_example",
  user_id: "123456789", chat_title: "Example Group", member_count: "42", ...over,
});

console.log("validation");
check("simple template is valid", checkTemplate("Welcome {first_name}!").ok);
check("every variable is valid",
  checkTemplate("{first_name}{last_name}{username}{user_id}{chat_title}{member_count}").ok);
check("unknown variable rejected", !checkTemplate("Hi {nickname}").ok);
check("unknown variable is named", checkTemplate("Hi {nickname}").unknown.includes("nickname"));
check("several unknown variables are all listed",
  checkTemplate("{a} {b}").unknown.length === 2);
check("empty template rejected", !checkTemplate("   ").ok);
check("overlong template rejected", !checkTemplate("x".repeat(MAX_TEMPLATE_LENGTH + 1)).ok);
check("plain text with no variables is valid", checkTemplate("Welcome everyone").ok);
check("a stray brace is harmless", checkTemplate("Welcome {first_name").ok);

console.log("rendering");
{
  const r = renderTemplate("Welcome {first_name} to {chat_title}!", member());
  check("renders", r.ok && r.text === "Welcome Rahim to Example Group!", r.text);
  check("no fallback when a username exists", r.fallback === false);
}
{
  const r = renderTemplate("Hi {username}", member({ username: "" }));
  check("missing username falls back to first name", r.ok && r.text === "Hi Rahim", r.text);
  check("fallback is reported", r.fallback === true);
}
{
  const r = renderTemplate("Welcome {first_name}!", member({ first_name: "" }));
  check("missing first name uses a neutral word", r.ok && r.text === "Welcome there!", r.text);
}
{
  const r = renderTemplate("{member_count} members", member());
  check("member count substitutes", r.text === "42 members", r.text);
}
{
  const r = renderTemplate("Hi {nickname}", member());
  check("unknown variable refuses to render", r.ok === false);
  check("refusal carries a reason", typeof r.error === "string" && r.error.length > 0);
}

console.log("injection safety");
{
  const r = renderTemplate("Welcome {first_name}!", member({ first_name: "<script>alert(1)</script>" }));
  check("member name is escaped", r.ok && !r.text.includes("<script>"), r.text);
  check("escaped form is present", r.text.includes("&lt;script&gt;"), r.text);
}
{
  const r = renderTemplate("<b>Bold</b> {first_name}", member());
  check("template markup is escaped, not honoured", r.ok && !r.text.includes("<b>"), r.text);
}
{
  const r = renderTemplate("Hi {first_name}", member({ first_name: '"><img src=x onerror=alert(1)>' }));
  check("attribute break-out is escaped", r.ok && !r.text.includes("<img"), r.text);
}
{
  const r = renderTemplate("Hi {first_name}", member({ first_name: "{chat_title}" }));
  check("a value cannot inject a variable", r.ok && r.text.includes("{chat_title}"), r.text);
}

console.log("formatting");
{
  const r = renderTemplate("Hi {first_name}\n{last_name}\n\n\n\nWelcome", member({ last_name: "" }));
  check("blank lines collapse", r.ok && !r.text.includes("\n\n\n"), JSON.stringify(r.text));
  check("result is trimmed", r.text === r.text.trim());
}
{
  const r = renderTemplate("{first_name}", PREVIEW_VALUES);
  check("preview values render", r.ok && r.text === "Rahim", r.text);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
