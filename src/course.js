// Exercises with their accepted answers, and the polls the presenter can start with one click.
// `accept` lists [value, tolerance] pairs, e.g., a share as percent or as a fraction.
// An exercise without `accept` is checked off with "Mark as done". Bonus exercises do not count
// toward finishing a chapter.
// The course of this deployment. Everything specific to one course is in this file.
export const title = "Rust4PM training";

export const chapters = {
  "1-event-data": "Chapter 1: Event data",
  "2-discovery-and-conformance": "Chapter 2: Discovery and conformance checking",
  "3-object-centric": "Chapter 3: Object-centric analysis",
};

export const exercises = {
  "1-event-data": {
    1: { title: "Offers per application", prompt: "Which share of the applications has more than one offer?", unit: "%", accept: [[27.16, 0.6], [0.2716, 0.006]], hint: "Divide the applications with more than one offer by all applications." },
    2: { title: "Days until cancellation", prompt: "What is the median number of days?", unit: "days", accept: [[31, 0.5]] },
    3: { title: "Overlapping offers", bonus: true, prompt: "In how many applications do offers overlap?", accept: [[8130, 0]], hint: "Count only applications with at least two offers." },
  },
  "2-discovery-and-conformance": {
    1: { title: "Two extreme models", prompt: "What is the precision of the flower model?", accept: [[0.239, 0.001]] },
    2: { title: "Where does the log deviate?", prompt: "How many variants deviate from the reference model?", accept: [[7, 0]] },
    3: { title: "Change the model", bonus: true, prompt: "What is the fitness of the changed model?", accept: [[0.999, 0.0011]], hint: "The new transition goes from the place after sending to the end." },
    4: { title: "Discovery on the applications", prompt: "What is the precision of the IM model of the applications?", accept: [[0.456, 0.001]] },
    5: { title: "Outcomes per loan goal", bonus: true, prompt: "Which share of the applications without a specified loan goal is cancelled?", unit: "%", accept: [[44.6, 0.6], [0.446, 0.006]], hint: "Take the last of A_Pending, A_Denied and A_Cancelled per application." },
  },
  "3-object-centric": {
    1: { title: "Pending and accepted", prompt: "Read both constraints in words, then mark the exercise as done." },
    2: { title: "Your own constraints", prompt: "For which share of the cancelled applications are the offers cancelled afterwards?", unit: "%", accept: [[4.4, 0.1], [0.044, 0.001]] },
    3: { title: "Packages of an order", prompt: "For which share of the orders does the constraint hold with All(items)?", unit: "%", accept: [[26.1, 0.1], [0.261, 0.001]] },
    4: { title: "Missing documents", bonus: true, prompt: "For which share of the accepted offers was their application incomplete before?", unit: "%", accept: [[73.4, 0.1], [0.734, 0.001]] },
  },
};

export const presetPolls = [
  { text: "What should the block at 15:00 be about?", options: ["A: Rust and performance", "B: Your own data"] },
  { text: "How much do you know about process mining?", options: ["Nothing yet", "Heard of it", "Used it", "I work on it"] },
  { text: "How much Python do you write?", options: ["Hardly any", "Now and then", "Every week", "Every day"] },
  { text: "Have you written Rust before?", options: ["No", "Tried it", "Yes, some projects", "Yes, a lot"] },
  { text: "How is the pace?", options: ["Too fast", "Just right", "Too slow"] },
  { text: "Where are you in the current exercise?", options: ["Not started", "Working on it", "Stuck", "Done"] },
  { text: "Which case notion fits the offer process best?", options: ["Application", "Offer", "Application with its offers"] },
];

// The line under an open poll in the OBS overlay, when the overlay does not show the link to the session page.
export const overlayHint = "Vote in your notebook or on the training page";

export function checkAnswer(exercise, raw) {
  const value = parseNumber(raw);
  if (value == null) return { ok: false, message: "Enter a number." };
  const ok = exercise.accept.some(([target, tol]) => Math.abs(value - target) <= tol + 1e-9);
  return { ok, message: ok ? "Correct." : exercise.hint ? `Not yet. ${exercise.hint}` : "Not yet." };
}

export function parseNumber(raw) {
  const text = String(raw ?? "").trim().replace(/[%\s]|days?/gi, "");
  // Accept 8,130 and 8130 as well as 0,239 for 0.239.
  const normalized = /^[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(text) ? text.replace(/,/g, "") : text.replace(",", ".");
  if (!/^-?\d*\.?\d+(e-?\d+)?$/i.test(normalized)) return null;
  return Number(normalized);
}
