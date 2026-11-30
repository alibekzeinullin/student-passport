/** Разделы SAT (content domains) — как в отчёте College Board «Knowledge and Skills». Тема → домен. */
export const SAT_DOMAINS: { section: "verbal" | "math"; name: string; share: string; topics: string[] }[] = [
  { section: "verbal", name: "Information and Ideas", share: "26%", topics: ["Central ideas and details", "Command of evidence: textual", "Command of evidence: quantitative", "Inferences"] },
  { section: "verbal", name: "Craft and Structure", share: "28%", topics: ["Words in context", "Text structure and purpose", "Cross-text connections"] },
  { section: "verbal", name: "Expression of Ideas", share: "20%", topics: ["Rhetorical synthesis", "Transitions"] },
  { section: "verbal", name: "Standard English Conventions", share: "26%", topics: ["Boundaries", "Form, structure, and sense"] },
  {
    section: "math",
    name: "Algebra",
    share: "35%",
    topics: ["Linear equations in one variable", "Linear equations in two variables", "Linear functions", "Systems of linear equations", "Linear inequalities"],
  },
  { section: "math", name: "Advanced Math", share: "35%", topics: ["Equivalent expressions", "Nonlinear equations and systems", "Nonlinear functions"] },
  {
    section: "math",
    name: "Problem-Solving and Data Analysis",
    share: "15%",
    topics: ["Ratios, rates, proportions", "Percentages", "One-variable data", "Two-variable data", "Probability", "Inference from samples", "Evaluating statistical claims"],
  },
  { section: "math", name: "Geometry and Trigonometry", share: "15%", topics: ["Area and volume", "Lines, angles, triangles", "Right triangles and trigonometry", "Circles"] },
];

function norm(s: string): string {
  return s.toLowerCase().replace(/\s+/g, " ").trim();
}

/** Домен темы; темы не из списка SAT — «Other». */
export function domainOf(topic: string, section: "verbal" | "math"): string {
  const t = norm(topic);
  return SAT_DOMAINS.find((d) => d.section === section && d.topics.some((x) => norm(x) === t))?.name ?? "Other";
}
