// app.js
import { initializeApp } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-app.js";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  arrayUnion
} from "https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore.js";

import { GEMINI_API_KEY, MODEL_NAME, FIREBASE_CONFIG } from "./config.js";

// Firebase init
const firebaseApp = initializeApp(FIREBASE_CONFIG);
const db = getFirestore(firebaseApp);

// user id for history
let userId = localStorage.getItem("ci_user_id");
if (!userId) {
  userId = "user_" + Math.random().toString(36).substring(2, 9);
  localStorage.setItem("ci_user_id", userId);
}

// DOM elements
const questionInput = document.getElementById("questionInput");
const askButton = document.getElementById("askButton");
const outputArea = document.getElementById("outputArea");
const loadingIndicator = document.getElementById("loadingIndicator");
const historyContainer = document.getElementById("historyContainer");
const questionsSolvedElem = document.getElementById("questionsSolved");

// Sidebar navigation (fixed to show response in Dashboard)
document.querySelectorAll(".menu-item").forEach(item => {
  item.addEventListener("click", function () {
    // Remove active class from all
    document.querySelectorAll(".menu-item").forEach(i => i.classList.remove("active"));
    this.classList.add("active");

    // Hide all content sections
    document.querySelectorAll(".input-section, .output-section").forEach(sec => {
      sec.style.display = "none";
    });

    const sectionId = this.getAttribute("data-section");

    if (sectionId) {
      document.getElementById(sectionId).style.display = "";

      // Show Instructor's Response only on Dashboard
      if (sectionId === "dashboardSection") {
        document.getElementById("responseSection").style.display = "";
      }

      // Load history when History section is clicked
      if (sectionId === "historySection") {
        loadHistory();
      }
    }
  });
});

// helper to escape HTML
function escapeHTML(str) {
  return str.replace(/[&<>"']/g, m => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;",
    '"': "&quot;", "'": "&#39;"
  }[m]));
}

// save Q&A to Firebase
async function saveHistory(question, answer) {
  const userDoc = doc(db, "histories", userId);
  const entry = { question, answer, time: new Date().toLocaleString() };
  const snap = await getDoc(userDoc);
  if (snap.exists()) {
    await updateDoc(userDoc, { entries: arrayUnion(entry) });
  } else {
    await setDoc(userDoc, { entries: [entry] });
  }
  // increment solved count visually
  const prev = parseInt(questionsSolvedElem.textContent) || 0;
  questionsSolvedElem.textContent = prev + 1;
}

// load Q&A from Firebase
async function loadHistory() {
  historyContainer.innerHTML = "<p>Loading...</p>";
  try {
    const userDoc = doc(db, "histories", userId);
    const snap = await getDoc(userDoc);
    if (!snap.exists() || !snap.data().entries?.length) {
      historyContainer.innerHTML = "<p>No history yet.</p>";
      return;
    }
    const entries = snap.data().entries.slice().reverse();
    historyContainer.innerHTML = entries
      .map(e => `
        <div class="history-item">
          <p><strong>Q:</strong> ${escapeHTML(e.question)}</p>
          <p><strong>A:</strong> ${escapeHTML(e.answer)}</p>
          <div class="small">${escapeHTML(e.time)}</div>
        </div>
      `).join("");
  } catch (err) {
    historyContainer.innerHTML = `<div class="error">Failed: ${escapeHTML(err.message)}</div>`;
  }
}

// ask Gemini logic
askButton.addEventListener("click", async () => {
  const question = questionInput.value.trim();
  if (!question) {
    outputArea.innerHTML = `<div class="error">Please write a question.</div>`;
    return;
  }
  outputArea.innerHTML = "";
  loadingIndicator.style.display = "block";
  askButton.disabled = true;

  try {
    const API_URL = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL_NAME}:generateContent?key=${GEMINI_API_KEY}`;
    const body = {
      contents: [{ role: "user", parts: [{ text: question }] }]
    };
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(`API error: ${res.status} ${errData.error?.message || ""}`);
    }
    const data = await res.json();
    let answer = "";
    if (data.candidates && data.candidates[0]?.content?.parts?.length) {
      answer = data.candidates[0].content.parts[0].text;
    } else if (data.error) {
      throw new Error(data.error.message || "Unknown error");
    } else {
      answer = "Unexpected response structure.";
    }

    const formatted = escapeHTML(answer)
      .replace(/```([\s\S]*?)```/g, (m, code) => `<pre><code>${code}</code></pre>`)
      .replace(/`([^`]+)`/g, (m, inline) => `<code>${inline}</code>`);

    outputArea.innerHTML = `<div>${formatted.replace(/\n\n/g, "</div><div>")}</div>`;

    await saveHistory(question, answer);
  } catch (err) {
    outputArea.innerHTML = `<div class="error">Error: ${escapeHTML(err.message)}</div>`;
  } finally {
    askButton.disabled = false;
    loadingIndicator.style.display = "none";
  }
});
