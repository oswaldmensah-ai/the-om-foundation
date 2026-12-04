const $ = (selector) => document.querySelector(selector);
const loginView = $("#login-view");
const editorView = $("#editor-view");
const loginMessage = $("#login-message");
const saveMessage = $("#save-message");
const contentForm = $("#content-form");
const saveButton = $("#save-button");
let content = null;
let dirty = false;

function showMessage(element, message, state = "") {
  element.textContent = message;
  element.dataset.state = state;
}

async function request(url, options = {}) {
  const response = await fetch(url, options);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || `Request failed (${response.status}).`);
  return body;
}

function getValue(object, path) {
  return path.split(".").reduce((value, part) => value[part], object);
}

function setValue(object, path, value) {
  const parts = path.split(".");
  const key = parts.pop();
  const parent = parts.reduce((current, part) => current[part], object);
  parent[key] = value;
}

function fieldLabel(path) {
  return path.split(".").slice(1).map((part) => {
    if (/^\d+$/.test(part)) return `Item ${Number(part) + 1}`;
    return part.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/^\w/, (letter) => letter.toUpperCase());
  }).join(" · ");
}

function allowedPreviewUrl(value) {
  if (value.startsWith("/uploads/") && /^\/uploads\/[A-Za-z0-9_-]+\.(?:jpe?g|png|gif|webp)$/i.test(value)) return value;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password) return url.href;
  } catch {
    return "";
  }
  return "";
}

function createField(path, value) {
  const wrapper = document.createElement("div");
  wrapper.className = "field";
  if (value.length > 100 || path.toLowerCase().includes("text") || path.toLowerCase().includes("intro")
    || path.toLowerCase().includes("lead") || path.toLowerCase().includes("quote")) {
    wrapper.classList.add("wide");
  }

  const label = document.createElement("label");
  label.className = "field-title";
  label.htmlFor = `field-${path.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
  label.textContent = fieldLabel(path);

  const input = document.createElement("textarea");
  input.id = label.htmlFor;
  input.value = value;
  input.dataset.path = path;
  input.addEventListener("input", () => {
    setValue(content, path, input.value);
    dirty = true;
    saveButton.disabled = false;
    showMessage(saveMessage, "Unsaved changes", "");
  });
  wrapper.append(label, input);

  if (path.endsWith(".image")) {
    const preview = document.createElement("img");
    preview.className = "image-preview";
    preview.alt = `${fieldLabel(path)} preview`;
    preview.hidden = !allowedPreviewUrl(value);
    preview.src = allowedPreviewUrl(value);
    wrapper.append(preview);

    const row = document.createElement("div");
    row.className = "upload-row";
    const file = document.createElement("input");
    file.type = "file";
    file.accept = "image/jpeg,image/png,image/gif,image/webp";
    file.setAttribute("aria-label", `Choose replacement for ${fieldLabel(path)}`);
    const status = document.createElement("span");
    status.className = "upload-status";
    file.addEventListener("change", async () => {
      if (!file.files || !file.files[0]) return;
      const formData = new FormData();
      formData.append("image", file.files[0]);
      status.textContent = "Uploading…";
      file.disabled = true;
      try {
        const result = await request("/api/admin/upload", { method: "POST", body: formData });
        setValue(content, path, result.url);
        input.value = result.url;
        preview.src = result.url;
        preview.hidden = false;
        dirty = true;
        saveButton.disabled = false;
        showMessage(saveMessage, "Image uploaded. Save changes to publish it.", "");
        status.textContent = "Uploaded";
      } catch (error) {
        status.textContent = error.message;
      } finally {
        file.disabled = false;
        file.value = "";
      }
    });
    row.append(file, status);
    wrapper.append(row);
    input.addEventListener("input", () => {
      const url = allowedPreviewUrl(input.value);
      preview.src = url;
      preview.hidden = !url;
    });
  }

  return wrapper;
}

function renderFields(value, path, fieldGrid) {
  if (typeof value === "string") {
    fieldGrid.append(createField(path, value));
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => renderFields(item, `${path}.${index}`, fieldGrid));
    return;
  }
  Object.entries(value).forEach(([key, item]) => renderFields(item, `${path}.${key}`, fieldGrid));
}

function renderEditor() {
  contentForm.replaceChildren();
  Object.entries(content).forEach(([section, values]) => {
    const sectionElement = document.createElement("section");
    sectionElement.className = "content-group";
    const heading = document.createElement("h2");
    heading.textContent = section.replace(/([a-z0-9])([A-Z])/g, "$1 $2");
    const fields = document.createElement("div");
    fields.className = "field-grid";
    renderFields(values, section, fields);
    sectionElement.append(heading, fields);
    contentForm.append(sectionElement);
  });
}

async function loadContent() {
  content = await request("/api/content");
  renderEditor();
  dirty = false;
  saveButton.disabled = true;
  showMessage(saveMessage, "All changes are saved.", "success");
}

async function checkSession() {
  try {
    const session = await request("/api/admin/session");
    if (session.authenticated) {
      loginView.hidden = true;
      editorView.hidden = false;
      await loadContent();
      return;
    }
    loginView.hidden = false;
  } catch (error) {
    $("#global-message").textContent = error.message;
  }
}

$("#login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const passwordInput = $("#password");
  showMessage(loginMessage, "Signing in…");
  try {
    await request("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: passwordInput.value })
    });
    passwordInput.value = "";
    loginView.hidden = true;
    editorView.hidden = false;
    await loadContent();
  } catch (error) {
    showMessage(loginMessage, error.message, "error");
  }
});

saveButton.addEventListener("click", async () => {
  saveButton.disabled = true;
  showMessage(saveMessage, "Saving…");
  try {
    await request("/api/admin/content", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(content)
    });
    dirty = false;
    showMessage(saveMessage, "Changes saved. Refresh the website to see them.", "success");
  } catch (error) {
    showMessage(saveMessage, error.message, "error");
    saveButton.disabled = !dirty;
  }
});

$("#logout-button").addEventListener("click", async () => {
  try {
    await request("/api/admin/logout", { method: "POST" });
    editorView.hidden = true;
    loginView.hidden = false;
    contentForm.replaceChildren();
    showMessage(loginMessage, "You have signed out.", "success");
  } catch (error) {
    showMessage(saveMessage, error.message, "error");
  }
});

window.addEventListener("beforeunload", (event) => {
  if (dirty) event.preventDefault();
});

checkSession();
