
const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];

let currentUser = null;
let gpsWatch = null;
let toastTimer;

function toast(message, error = false) {
  const el = $("#toast");
  el.textContent = message;
  el.style.background = error ? "#a52d3b" : "#08132f";
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 3000);
}

async function api(url, options = {}) {
  const response = await fetch(url, {
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {})
    },
    ...options
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || "Server xatosi");
  }

  return data;
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function showAuth(register = false) {
  $("#authView").classList.remove("hidden");
  $("#appView").classList.add("hidden");

  $("#loginForm").classList.toggle("hidden", register);
  $("#registerForm").classList.toggle("hidden", !register);

  $("#authTitle").textContent =
    register ? "Hisob yaratish" : "Tizimga kirish";

  $("#authSubtitle").textContent =
    register
      ? "Platformaga qo‘shilish uchun ma’lumotlaringizni kiriting."
      : "Hisobingizga kirib, ta’limni davom ettiring.";

  $("#switchText").textContent =
    register ? "Hisobingiz bormi?" : "Hisobingiz yo‘qmi?";

  $("#switchAuth").textContent =
    register ? "Tizimga kirish" : "Ro‘yxatdan o‘tish";

  $("#authMessage").textContent = "";
}

function showApp(user) {
  currentUser = user;

  $("#authView").classList.add("hidden");
  $("#appView").classList.remove("hidden");

  $("#userName").textContent = user.name;
  $("#welcomeName").textContent = user.name.split(" ")[0];
  $("#userAvatar").textContent = user.name.charAt(0).toUpperCase();

  const roles = {
    student: "O‘quvchi",
    parent: "Ota-ona",
    teacher: "O‘qituvchi"
  };

  $("#userRole").textContent = roles[user.role];

  $$(".teacher-only").forEach(el =>
    el.classList.toggle("hidden", user.role !== "teacher")
  );

  $$(".student-only").forEach(el =>
    el.classList.toggle("hidden", user.role !== "student")
  );

  $$(".parent-only").forEach(el =>
    el.classList.toggle("hidden", user.role !== "parent")
  );

  $("#gpsNav").classList.toggle(
    "hidden",
    user.role === "teacher"
  );

  navigate("dashboard");
  loadAll();
}

const pageTitles = {
  dashboard: "Bosh sahifa",
  schedule: "Dars jadvali",
  grades: "Baholar",
  attendance: "Davomat",
  library: "Kutubxona",
  gps: "Joylashuv"
};

function navigate(page) {
  $$(".page").forEach(el => {
    el.classList.toggle("active", el.id === "page-" + page);
  });

  $$(".nav").forEach(el => {
    el.classList.toggle("active", el.dataset.page === page);
  });

  $("#pageTitle").textContent = pageTitles[page] || "Bosh sahifa";
  $("#sidebar").classList.remove("open");

  if (page === "gps" && currentUser?.role === "parent") {
    loadChildren();
  }
}

$$("[data-page]").forEach(button => {
  button.addEventListener("click", () => {
    navigate(button.dataset.page);
  });
});

$("#menuToggle").addEventListener("click", () => {
  $("#sidebar").classList.toggle("open");
});

$("#switchAuth").addEventListener("click", () => {
  const registering = !$("#registerForm").classList.contains("hidden");
  showAuth(!registering);
});

$("#registerRole").addEventListener("change", event => {
  $("#gradeField").classList.toggle(
    "hidden",
    event.target.value !== "student"
  );
});

// REGISTER
$("#registerForm").addEventListener("submit", async event => {
  event.preventDefault();

  const form = Object.fromEntries(new FormData(event.currentTarget));

  try {
    const result = await api("/api/register", {
      method: "POST",
      body: JSON.stringify(form)
    });

    showApp(result.user);
    toast("Akkauntingiz yaratildi!");

  } catch (error) {
    $("#authMessage").textContent = error.message;
  }
});

// LOGIN
$("#loginForm").addEventListener("submit", async event => {
  event.preventDefault();

  const form = Object.fromEntries(new FormData(event.currentTarget));

  try {
    const result = await api("/api/login", {
      method: "POST",
      body: JSON.stringify(form)
    });

    showApp(result.user);
    toast("Tizimga muvaffaqiyatli kirdingiz!");

  } catch (error) {
    $("#authMessage").textContent = error.message;
  }
});

// LOGOUT
$("#logoutBtn").addEventListener("click", async () => {
  stopGps();

  try {
    await api("/api/logout", { method: "POST" });
  } catch {}

  currentUser = null;
  showAuth(false);
});

// LOAD ALL
async function loadAll() {
  await Promise.allSettled([
    loadLessons(),
    loadGrades(),
    loadAttendance(),
    loadMaterials()
  ]);

  if (currentUser.role === "teacher") {
    await loadStudents();
  }

  if (currentUser.role === "parent") {
    await loadChildren();
  }
}

// LESSONS
async function loadLessons() {
  try {
    const { lessons } = await api("/api/lessons");

    $("#statLessons").textContent = lessons.length;

    $("#dashboardLessons").innerHTML = lessons.length
      ? lessons.map(lesson => `
        <div class="lesson-row">
          <span class="lesson-time">
            ${escapeHTML(lesson.start_time)}–${escapeHTML(lesson.end_time)}
          </span>
          <div>
            <b>${escapeHTML(lesson.title)}</b>
            <small>
              ${escapeHTML(lesson.subject)}
              · ${escapeHTML(lesson.day)}
              · ${escapeHTML(lesson.teacher)}
            </small>
          </div>
        </div>
      `).join("")
      : `<div class="empty">Hozircha darslar mavjud emas.</div>`;

    $("#scheduleList").innerHTML = lessons.length
      ? `
        <div class="table-head">
          <span>Dars</span>
          <span>Fan / sinf</span>
          <span>Kun va vaqt</span>
          <span>Xona</span>
        </div>
        ${lessons.map(lesson => `
          <div class="table-row">
            <b>${escapeHTML(lesson.title)}</b>
            <span>${escapeHTML(lesson.subject)} · ${escapeHTML(lesson.grade)}-sinf</span>
            <span>${escapeHTML(lesson.day)}<br>
              ${escapeHTML(lesson.start_time)}–${escapeHTML(lesson.end_time)}
            </span>
            <span>${escapeHTML(lesson.room || "—")}</span>
          </div>
        `).join("")}
      `
      : `<div class="empty">Dars jadvali hali kiritilmagan.</div>`;

  } catch (error) {
    toast(error.message, true);
  }
}

// GRADES
async function loadGrades() {
  try {
    const { grades } = await api("/api/grades");

    $("#statGrades").textContent = grades.length;

    $("#gradesList").innerHTML = grades.length
      ? `
        <div class="table-head">
          <span>O‘quvchi</span>
          <span>Fan</span>
          <span>Baho</span>
          <span>Sana</span>
        </div>
        ${grades.map(g => `
          <div class="table-row">
            <b>${escapeHTML(g.student_name || currentUser.name)}</b>
            <span>${escapeHTML(g.subject)}</span>
            <span><i class="pill">${g.score}/100</i></span>
            <span>${escapeHTML((g.created_at || "").slice(0, 10))}</span>
          </div>
        `).join("")}
      `
      : `<div class="empty">Hozircha baholar mavjud emas.</div>`;

  } catch (error) {
    toast(error.message, true);
  }
}

// ATTENDANCE
async function loadAttendance() {
  try {
    const { attendance } = await api("/api/attendance");

    $("#statAttendance").textContent = attendance.length;

    const labels = {
      present: "Qatnashdi",
      absent: "Kelmagan",
      late: "Kechikdi"
    };

    $("#attendanceList").innerHTML = attendance.length
      ? `
        <div class="table-head">
          <span>O‘quvchi</span>
          <span>Sana</span>
          <span>Holat</span>
          <span>Izoh</span>
        </div>
        ${attendance.map(a => `
          <div class="table-row">
            <b>${escapeHTML(a.student_name || currentUser.name)}</b>
            <span>${escapeHTML(a.day)}</span>
            <span><i class="pill">${labels[a.status]}</i></span>
            <span>${escapeHTML(a.note || "—")}</span>
          </div>
        `).join("")}
      `
      : `<div class="empty">Davomat hali kiritilmagan.</div>`;

  } catch (error) {
    toast(error.message, true);
  }
}

// TEACHER STUDENTS
async function loadStudents() {
  try {
    const { students } = await api("/api/students");

    const options = `
      <option value="">O‘quvchini tanlang</option>
      ${students.map(s => `
        <option value="${s.id}">
          ${escapeHTML(s.name)} — ${escapeHTML(s.grade || "Sinf yo‘q")}
        </option>
      `).join("")}
    `;

    $("#gradeStudent").innerHTML = options;
    $("#attendanceStudent").innerHTML = options;

  } catch (error) {
    toast(error.message, true);
  }
}

// LIBRARY
async function loadMaterials() {
  try {
    const { materials } = await api("/api/materials");

    $("#materialsList").innerHTML = materials.length
      ? materials.map(m => `
        <article class="material-card">
          <h3>${escapeHTML(m.title)}</h3>
          <b>${escapeHTML(m.subject)}</b>
          <p>${escapeHTML(m.description || "O‘quv materiali")}</p>
          <a href="${escapeHTML(m.url)}" target="_blank" rel="noopener noreferrer">
            Materialni ochish ↗
          </a>
        </article>
      `).join("")
      : `<div class="empty">Kutubxonada materiallar hali yo‘q.</div>`;

  } catch (error) {
    toast(error.message, true);
  }
}

// TEACHER: ADD LESSON
$("#lessonForm").addEventListener("submit", async event => {
  event.preventDefault();

  try {
    await api("/api/lessons", {
      method: "POST",
      body: JSON.stringify(
        Object.fromEntries(new FormData(event.currentTarget))
      )
    });

    event.currentTarget.reset();
    toast("Dars jadvalga qo‘shildi!");
    loadLessons();

  } catch (error) {
    toast(error.message, true);
  }
});

// TEACHER: ADD GRADE
$("#gradeForm").addEventListener("submit", async event => {
  event.preventDefault();

  try {
    await api("/api/grades", {
      method: "POST",
      body: JSON.stringify(
        Object.fromEntries(new FormData(event.currentTarget))
      )
    });

    event.currentTarget.reset();
    toast("Baho saqlandi!");
    loadGrades();

  } catch (error) {
    toast(error.message, true);
  }
});

// TEACHER: ATTENDANCE
$("#attendanceForm").addEventListener("submit", async event => {
  event.preventDefault();

  try {
    await api("/api/attendance", {
      method: "POST",
      body: JSON.stringify(
        Object.fromEntries(new FormData(event.currentTarget))
      )
    });

    event.currentTarget.reset();
    toast("Davomat saqlandi!");
    loadAttendance();

  } catch (error) {
    toast(error.message, true);
  }
});

// TEACHER: ADD MATERIAL
$("#materialForm").addEventListener("submit", async event => {
  event.preventDefault();

  try {
    await api("/api/materials", {
      method: "POST",
      body: JSON.stringify(
        Object.fromEntries(new FormData(event.currentTarget))
      )
    });

    event.currentTarget.reset();
    toast("Material kutubxonaga qo‘shildi!");
    loadMaterials();

  } catch (error) {
    toast(error.message, true);
  }
});

// PARENT: LINK CHILD
$("#linkChildForm").addEventListener("submit", async event => {
  event.preventDefault();

  try {
    await api("/api/parent/link", {
      method: "POST",
      body: JSON.stringify(
        Object.fromEntries(new FormData(event.currentTarget))
      )
    });

    event.currentTarget.reset();
    toast("Farzand bog‘landi!");
    loadChildren();

  } catch (error) {
    toast(error.message, true);
  }
});

// PARENT: CHILDREN
async function loadChildren() {
  try {
    const { children } = await api("/api/parent/children");

    $("#childrenList").innerHTML = children.length
      ? children.map(child => `
        <div class="lesson-row">
          <div>
            <b>${escapeHTML(child.name)}</b>
            <small>${escapeHTML(child.grade || "")}-sinf</small>
          </div>
          <button class="link-btn" data-location="${child.id}">
            Joylashuv
          </button>
        </div>
      `).join("")
      : `<div class="empty">Hali farzand bog‘lanmagan.</div>`;

    $$("[data-location]").forEach(button => {
      button.addEventListener("click", () => {
        getChildLocation(button.dataset.location);
      });
    });

  } catch (error) {
    $("#childrenList").textContent = error.message;
  }
}

async function getChildLocation(id) {
  try {
    const { location } = await api(
      `/api/parent/children/${id}/location`
    );

    $("#childLocations").innerHTML = `
      <p>Oxirgi yangilanish: ${escapeHTML(location.updated_at)}</p>
      <a target="_blank" rel="noopener noreferrer"
         href="https://www.google.com/maps?q=${location.latitude},${location.longitude}">
        Xaritada ko‘rish →
      </a>
    `;

  } catch (error) {
    $("#childLocations").textContent = error.message;
  }
}

// GPS
function stopGps() {
  if (gpsWatch !== null && navigator.geolocation) {
    navigator.geolocation.clearWatch(gpsWatch);
  }
  gpsWatch = null;
}

async function setGps(enabled) {
  try {
    await api("/api/gps/consent", {
      method: "POST",
      body: JSON.stringify({ enabled })
    });

    if (!enabled) {
      stopGps();
      $("#gpsStatus").textContent = "Joylashuv ulashish o‘chirildi.";
      return;
    }

    if (!navigator.geolocation) {
      throw new Error("Brauzeringiz GPS xizmatini qo‘llamaydi.");
    }

    $("#gpsStatus").textContent = "Joylashuv aniqlanmoqda...";

    gpsWatch = navigator.geolocation.watchPosition(
      async position => {
        try {
          await api("/api/gps/location", {
            method: "POST",
            body: JSON.stringify({
              latitude: position.coords.latitude,
              longitude: position.coords.longitude,
              accuracy: position.coords.accuracy
            })
          });

          $("#gpsStatus").textContent =
            "Joylashuv ulashilmoqda. Istalgan vaqtda o‘chirishingiz mumkin.";

        } catch (error) {
          $("#gpsStatus").textContent = error.message;
        }
      },
      error => {
        $("#gpsStatus").textContent = "GPS xatosi: " + error.message;
      },
      {
        enableHighAccuracy: true,
        maximumAge: 10000,
        timeout: 15000
      }
    );

  } catch (error) {
    $("#gpsConsent").checked = false;
    $("#gpsStatus").textContent = error.message;
  }
}

$("#gpsConsent").addEventListener("change", event => {
  setGps(event.target.checked);
});

// INITIALIZE
(async function init() {
  $("#gradeField").classList.remove("hidden");

  try {
    const { user } = await api("/api/me");

    if (user) {
      showApp(user);
    } else {
      showAuth(false);
    }
  } catch {
    showAuth(false);
  }
})();

// O'CHIRISH KERAK BO'LGAN QATORGA O'XSHASH:
// errorBox.textContent = "Server xatosi";
// errorBox.style.display = "block";