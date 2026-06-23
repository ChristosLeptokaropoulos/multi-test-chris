(function () {
  "use strict";

  const STORAGE_KEY = "praktorasMistakes";

  const tests = [
    { id: "test-1", title: "Τεστ 1", subtitle: "Ερωτήσεις 1-100", start: 1, end: 100 },
    { id: "test-2", title: "Τεστ 2", subtitle: "Ερωτήσεις 101-200", start: 101, end: 200 },
    { id: "test-3", title: "Τεστ 3", subtitle: "Ερωτήσεις 201-300", start: 201, end: 300 },
    { id: "test-4", title: "Τεστ 4", subtitle: "Ερωτήσεις 301-400", start: 301, end: 400 },
    { id: "test-5", title: "Τεστ 5", subtitle: "Ερωτήσεις 401-500", start: 401, end: 500 },
    { id: "test-6", title: "Τεστ 6", subtitle: "Ερωτήσεις 501-600", start: 501, end: 600 },
    { id: "test-300-a", title: "Τεστ 300 Α", subtitle: "Ερωτήσεις 1-300", start: 1, end: 300 },
    { id: "test-300-b", title: "Τεστ 300 Β", subtitle: "Ερωτήσεις 301-600", start: 301, end: 600 },
    { id: "test-600", title: "Μεγάλο τεστ", subtitle: "Όλες οι 600 ερωτήσεις", start: 1, end: 600 },
  ];

  const byId = new Map((window.QUESTIONS || []).map((question) => [question.id, question]));

  const elements = {
    homeButton: document.getElementById("homeButton"),
    homeView: document.getElementById("homeView"),
    testView: document.getElementById("testView"),
    resultView: document.getElementById("resultView"),
    testGrid: document.getElementById("testGrid"),
    testMeta: document.getElementById("testMeta"),
    testTitle: document.getElementById("testTitle"),
    answeredCount: document.getElementById("answeredCount"),
    progressBar: document.getElementById("progressBar"),
    questionCounter: document.getElementById("questionCounter"),
    questionText: document.getElementById("questionText"),
    answersForm: document.getElementById("answersForm"),
    prevButton: document.getElementById("prevButton"),
    nextButton: document.getElementById("nextButton"),
    submitButton: document.getElementById("submitButton"),
    resultTitle: document.getElementById("resultTitle"),
    resultScore: document.getElementById("resultScore"),
    mistakeInfo: document.getElementById("mistakeInfo"),
    retryButton: document.getElementById("retryButton"),
    mistakeButton: document.getElementById("mistakeButton"),
    clearMistakesButton: document.getElementById("clearMistakesButton"),
    wrongList: document.getElementById("wrongList"),
  };

  let activeTest = null;
  let activeQuestions = [];
  let activeIndex = 0;
  let answers = {};
  let lastCompletedTest = null;
  let lastWrongIds = [];

  function readMistakes() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      return Array.isArray(parsed) ? parsed.filter((id) => byId.has(id)) : [];
    } catch (error) {
      return [];
    }
  }

  function writeMistakes(ids) {
    const unique = Array.from(new Set(ids)).filter((id) => byId.has(id)).sort((a, b) => a - b);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(unique));
    return unique;
  }

  function addMistakes(ids) {
    return writeMistakes(readMistakes().concat(ids));
  }

  function removeMistakes(ids) {
    const removeSet = new Set(ids);
    return writeMistakes(readMistakes().filter((id) => !removeSet.has(id)));
  }

  function showView(name) {
    elements.homeView.classList.toggle("hidden", name !== "home");
    elements.testView.classList.toggle("hidden", name !== "test");
    elements.resultView.classList.toggle("hidden", name !== "result");
    elements.homeButton.classList.toggle("hidden", name === "home");
  }

  function getRangeQuestions(start, end) {
    return (window.QUESTIONS || []).filter((question) => question.id >= start && question.id <= end);
  }

  function buildTestCards() {
    elements.testGrid.textContent = "";
    tests.forEach((test) => {
      const button = document.createElement("button");
      button.className = "test-card";
      button.type = "button";
      button.innerHTML = `<strong>${test.title}</strong><span>${test.subtitle}</span>`;
      button.addEventListener("click", () => startTest(test, getRangeQuestions(test.start, test.end)));
      elements.testGrid.appendChild(button);
    });

    const mistakeIds = readMistakes();
    const mistakeButton = document.createElement("button");
    mistakeButton.className = "test-card";
    mistakeButton.type = "button";
    mistakeButton.disabled = mistakeIds.length === 0;
    mistakeButton.innerHTML = `<strong>Τεστ λαθών</strong><span>${mistakeIds.length ? `${mistakeIds.length} ερωτήσεις από προηγούμενα λάθη` : "Δεν υπάρχουν αποθηκευμένα λάθη"}</span>`;
    mistakeButton.addEventListener("click", startMistakeTest);
    elements.testGrid.appendChild(mistakeButton);
  }

  function startMistakeTest() {
    const ids = readMistakes();
    const questions = ids.map((id) => byId.get(id)).filter(Boolean);
    if (!questions.length) {
      buildTestCards();
      return;
    }
    startTest({ id: "mistakes", title: "Τεστ λαθών", subtitle: `${questions.length} ερωτήσεις` }, questions);
  }

  function startTest(test, questions) {
    activeTest = test;
    activeQuestions = questions.slice();
    activeIndex = 0;
    answers = {};
    lastCompletedTest = test;
    lastWrongIds = [];
    showView("test");
    renderQuestion();
  }

  function selectedAnswerFor(questionId) {
    return answers[String(questionId)] || "";
  }

  function renderQuestion() {
    const question = activeQuestions[activeIndex];
    const answered = Object.keys(answers).filter((id) => answers[id]).length;
    const progress = activeQuestions.length ? ((activeIndex + 1) / activeQuestions.length) * 100 : 0;

    elements.testMeta.textContent = activeTest.subtitle;
    elements.testTitle.textContent = activeTest.title;
    elements.answeredCount.textContent = `${answered}/${activeQuestions.length}`;
    elements.progressBar.style.width = `${progress}%`;
    elements.questionCounter.textContent = `Ερώτηση ${activeIndex + 1} από ${activeQuestions.length} · #${question.id}`;
    elements.questionText.textContent = question.question;
    elements.answersForm.textContent = "";

    question.options.forEach((option) => {
      const label = document.createElement("label");
      label.className = "answer-option";

      const input = document.createElement("input");
      input.type = "radio";
      input.name = "answer";
      input.value = option.key;
      input.checked = selectedAnswerFor(question.id) === option.key;
      input.addEventListener("change", () => {
        answers[String(question.id)] = option.key;
        renderQuestion();
      });

      const letter = document.createElement("span");
      letter.className = "answer-letter";
      letter.textContent = option.key;

      const text = document.createElement("span");
      text.textContent = option.text;

      label.append(input, letter, text);
      elements.answersForm.appendChild(label);
    });

    elements.prevButton.disabled = activeIndex === 0;
    elements.nextButton.disabled = activeIndex >= activeQuestions.length - 1;
    elements.submitButton.textContent = Object.keys(answers).length === activeQuestions.length ? "Ολοκλήρωση" : "Ολοκλήρωση με κενές απαντήσεις";
  }

  function finishTest() {
    const wrong = [];
    const corrected = [];
    let correct = 0;

    activeQuestions.forEach((question) => {
      const selected = selectedAnswerFor(question.id);
      if (selected === question.correct) {
        correct += 1;
        corrected.push(question.id);
      } else {
        wrong.push(question.id);
      }
    });

    removeMistakes(corrected);
    addMistakes(wrong);

    lastCompletedTest = activeTest;
    lastWrongIds = wrong;
    renderResults(correct, wrong);
  }

  function findOption(question, key) {
    return question.options.find((option) => option.key === key);
  }

  function renderResults(correct, wrongIds) {
    const total = activeQuestions.length;
    const percentage = total ? Math.round((correct / total) * 100) : 0;
    const mistakes = readMistakes();

    elements.resultTitle.textContent = lastCompletedTest.title;
    elements.resultScore.textContent = `${correct}/${total} σωστές (${percentage}%)`;
    elements.mistakeInfo.textContent = mistakes.length
      ? `Στο τεστ λαθών υπάρχουν τώρα ${mistakes.length} ερωτήσεις.`
      : "Δεν υπάρχουν αποθηκευμένα λάθη.";
    elements.mistakeButton.disabled = mistakes.length === 0;
    elements.clearMistakesButton.disabled = mistakes.length === 0;
    elements.wrongList.textContent = "";

    if (!wrongIds.length) {
      const empty = document.createElement("div");
      empty.className = "wrong-item";
      empty.textContent = "Δεν έγινε κανένα λάθος σε αυτό το τεστ.";
      elements.wrongList.appendChild(empty);
    } else {
      wrongIds.forEach((id) => {
        const question = byId.get(id);
        const selected = selectedAnswerFor(id);
        const selectedOption = selected ? findOption(question, selected) : null;
        const correctOption = findOption(question, question.correct);
        const item = document.createElement("div");
        item.className = "wrong-item";

        const title = document.createElement("h3");
        title.textContent = `#${question.id} ${question.question}`;

        const wrongText = document.createElement("p");
        wrongText.className = "wrong-text";
        wrongText.textContent = selectedOption
          ? `Η απάντησή σας: ${selectedOption.key}. ${selectedOption.text}`
          : "Η απάντησή σας: κενή";

        const correctText = document.createElement("p");
        correctText.className = "correct-text";
        correctText.textContent = `Σωστή απάντηση: ${correctOption.key}. ${correctOption.text}`;

        item.append(title, wrongText, correctText);
        elements.wrongList.appendChild(item);
      });
    }

    showView("result");
  }

  elements.homeButton.addEventListener("click", () => {
    buildTestCards();
    showView("home");
  });

  elements.prevButton.addEventListener("click", () => {
    if (activeIndex > 0) {
      activeIndex -= 1;
      renderQuestion();
    }
  });

  elements.nextButton.addEventListener("click", () => {
    if (activeIndex < activeQuestions.length - 1) {
      activeIndex += 1;
      renderQuestion();
    }
  });

  elements.submitButton.addEventListener("click", finishTest);

  elements.retryButton.addEventListener("click", () => {
    if (!lastCompletedTest) {
      showView("home");
      return;
    }
    if (lastCompletedTest.id === "mistakes") {
      startMistakeTest();
      return;
    }
    startTest(lastCompletedTest, getRangeQuestions(lastCompletedTest.start, lastCompletedTest.end));
  });

  elements.mistakeButton.addEventListener("click", startMistakeTest);

  elements.clearMistakesButton.addEventListener("click", () => {
    writeMistakes([]);
    elements.mistakeInfo.textContent = "Τα αποθηκευμένα λάθη καθαρίστηκαν.";
    elements.mistakeButton.disabled = true;
    elements.clearMistakesButton.disabled = true;
    buildTestCards();
  });

  document.addEventListener("keydown", (event) => {
    if (elements.testView.classList.contains("hidden")) {
      return;
    }

    if (event.key === "ArrowLeft") {
      elements.prevButton.click();
    } else if (event.key === "ArrowRight") {
      elements.nextButton.click();
    }
  });

  buildTestCards();
  showView("home");
})();
