const $ = (selector) => document.querySelector(selector);
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#039;"
}[character]));
const hasText = (value) => typeof value === "string" && value.trim().length > 0;

$("#year").textContent = new Date().getFullYear();

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timeout);
  showToast.timeout = setTimeout(() => toast.classList.remove("show"), 3000);
}

function copyText(value) {
  navigator.clipboard.writeText(value).then(() => showToast("Copied to clipboard")).catch(() => {
    const field = document.createElement("textarea");
    field.value = value;
    document.body.appendChild(field);
    field.select();
    document.execCommand("copy");
    field.remove();
    showToast("Copied to clipboard");
  });
}

function getValue(object, path) {
  return path.split(".").reduce((value, part) => value[part], object);
}

function setImage(element, image, overlay) {
  if (!element || !hasText(image)) return;
  let url;
  try {
    const parsed = new URL(image, window.location.origin);
    if (!["https:", "http:"].includes(parsed.protocol)) return;
    if (parsed.origin !== window.location.origin && parsed.protocol !== "https:") return;
    url = parsed.href.replace(/["\\\n\r]/g, "");
  } catch {
    return;
  }
  element.style.backgroundImage = `${overlay}, url("${url}")`;
}

function renderContent(content) {
  document.querySelectorAll("[data-content]").forEach((element) => {
    const value = getValue(content, element.dataset.content);
    if (typeof value === "string") element.textContent = value;
  });

  $("#trust-grid").innerHTML = content.trust.map((value) => `
    <div><span>${escapeHtml(value.number)}</span><strong>${escapeHtml(value.label)}</strong></div>
  `).join("");

  $("#purpose-grid").innerHTML = content.about.purpose.map((item) => `
    <article>
      <span class="purpose-number">${escapeHtml(item.number)}</span>
      <h3>${escapeHtml(item.title)}</h3>
      <p>${escapeHtml(item.text)}</p>
    </article>
  `).join("");

  $("#cause-grid").innerHTML = content.causes.items.map((cause) => `
    <article class="cause-card">
      <span class="cause-icon">${escapeHtml(cause.number)}</span>
      <h3>${escapeHtml(cause.title)}</h3>
      <p>${escapeHtml(cause.text)}</p>
      <a class="text-link green" href="#donate">${escapeHtml(cause.action)} <span aria-hidden="true">→</span></a>
    </article>
  `).join("");

  $("#project-grid").innerHTML = content.projects.items.map((project) => `
    <article class="project-card">
      <div class="project-image" role="img" aria-label="${escapeHtml(project.title)}"></div>
      <div class="project-content">
        <div class="project-meta"><span>${escapeHtml(project.category)}</span><span>${escapeHtml(project.status)}</span></div>
        <h3>${escapeHtml(project.title)}</h3>
        <p>${escapeHtml(project.text)}</p>
      </div>
    </article>
  `).join("");

  document.querySelectorAll(".project-image").forEach((element, index) => {
    setImage(element, content.projects.items[index].image, "linear-gradient(rgba(16,39,31,.05),rgba(16,39,31,.28))");
  });
  setImage($(".card-image"), content.hero.image, "linear-gradient(160deg, rgba(16,39,31,.08), rgba(16,39,31,.52))");

  $("#stats-grid").innerHTML = content.impact.stats.map((stat) => `
    <div class="stat"><strong>${escapeHtml(stat.value)}</strong><span>${escapeHtml(stat.label)}</span></div>
  `).join("");

  const foundation = content.foundation;
  const validMobileMoney = foundation.mobileMoney.filter((account) =>
    hasText(account.number) && hasText(account.accountName)
  );
  const bank = foundation.bank;
  const hasBank = hasText(bank.bankName) && hasText(bank.accountName) && hasText(bank.accountNumber);

  let paymentMarkup = "";
  validMobileMoney.forEach((account) => {
    paymentMarkup += `
      <article class="payment-card">
        <span class="payment-label">Mobile Money</span>
        <h3>${escapeHtml(account.network)}</h3>
        <div class="payment-detail"><span>Account name</span><strong>${escapeHtml(account.accountName)}</strong></div>
        <div class="payment-detail"><span>Number</span><strong>${escapeHtml(account.number)}</strong></div>
        <button class="copy-button" type="button" data-copy="${escapeHtml(account.number)}">Copy number</button>
      </article>
    `;
  });
  if (hasBank) {
    paymentMarkup += `
      <article class="payment-card">
        <span class="payment-label">Bank transfer</span>
        <h3>${escapeHtml(bank.bankName)}</h3>
        <div class="payment-detail"><span>Account name</span><strong>${escapeHtml(bank.accountName)}</strong></div>
        <div class="payment-detail"><span>Account number</span><strong>${escapeHtml(bank.accountNumber)}</strong></div>
        ${hasText(bank.branch) ? `<div class="payment-detail"><span>Branch</span><strong>${escapeHtml(bank.branch)}</strong></div>` : ""}
        <button class="copy-button" type="button" data-copy="${escapeHtml(bank.accountNumber)}">Copy account number</button>
      </article>
    `;
  }
  if (!paymentMarkup) {
    paymentMarkup = `
      <article class="payment-card empty">
        <span class="payment-label">Donation details</span>
        <h3>Official accounts coming soon</h3>
        <p>We are preparing verified Mobile Money and bank details. Please contact us before sending a donation.</p>
      </article>
    `;
    $("#notification-card").hidden = true;
  } else {
    $("#notification-card").hidden = false;
  }
  $("#payment-grid").innerHTML = paymentMarkup;

  const hasWhatsApp = hasText(foundation.whatsapp);
  let contactMarkup = "";
  if (hasText(foundation.phone)) {
    contactMarkup += `<article class="contact-card"><span>Phone</span><a href="tel:${escapeHtml(foundation.phone.replace(/\s/g, ""))}">${escapeHtml(foundation.phone)}</a></article>`;
  }
  if (hasWhatsApp) {
    contactMarkup += `<article class="contact-card"><span>WhatsApp</span><a href="https://wa.me/${encodeURIComponent(foundation.whatsapp)}?text=${encodeURIComponent("Hello Hope & Dignity Foundation, I would like to support your work.")}" target="_blank" rel="noopener">Start a conversation</a></article>`;
  }
  if (hasText(foundation.email)) {
    contactMarkup += `<article class="contact-card"><span>Email</span><a href="mailto:${escapeHtml(foundation.email)}">${escapeHtml(foundation.email)}</a></article>`;
  }
  if (!contactMarkup) {
    contactMarkup = `<article class="contact-card empty"><span>Contact details</span><p>Official phone, email and WhatsApp details are coming soon.</p></article>`;
  }
  $("#contact-details").innerHTML = contactMarkup;

  bindDonationForm(foundation);
}

function bindDonationForm(foundation) {
  const form = $("#donation-form");
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const message = $("#form-message");
    const data = new FormData(form);
    if (data.get("website")) return;
    if (!form.checkValidity() || !data.get("consent")) {
      message.textContent = "Please complete the required fields and accept the consent statement.";
      form.reportValidity();
      return;
    }

    const notification = [
      "Donation notification — not confirmation of receipt",
      `Name: ${data.get("name")}`,
      `Contact: ${data.get("contact")}`,
      `Amount: ${data.get("currency")} ${data.get("amount")}`,
      `Method: ${data.get("method")}`,
      `Date: ${data.get("date")}`,
      `Reference: ${data.get("reference") || "Not provided"}`,
      `Cause: ${data.get("cause")}`
    ].join("\n");

    if (hasText(foundation.whatsapp)) {
      window.open(`https://wa.me/${encodeURIComponent(foundation.whatsapp)}?text=${encodeURIComponent(notification)}`, "_blank", "noopener");
      message.textContent = "Your notification is ready to send through WhatsApp.";
    } else if (hasText(foundation.email)) {
      window.location.href = `mailto:${foundation.email}?subject=${encodeURIComponent("Donation notification")}&body=${encodeURIComponent(notification)}`;
      message.textContent = "Your notification is ready in your email application.";
    } else {
      message.textContent = "Official contact details are not yet available.";
    }
  });
}

const menuButton = $(".menu-toggle");
const navigation = $(".main-nav");
menuButton.addEventListener("click", () => {
  const open = menuButton.getAttribute("aria-expanded") === "true";
  menuButton.setAttribute("aria-expanded", String(!open));
  menuButton.setAttribute("aria-label", open ? "Open menu" : "Close menu");
  navigation.classList.toggle("open", !open);
});
navigation.addEventListener("click", (event) => {
  if (event.target.matches("a")) {
    menuButton.setAttribute("aria-expanded", "false");
    menuButton.setAttribute("aria-label", "Open menu");
    navigation.classList.remove("open");
  }
});

document.addEventListener("click", (event) => {
  const copyButton = event.target.closest("[data-copy]");
  if (copyButton) copyText(copyButton.dataset.copy);
});

fetch("/api/content")
  .then((response) => {
    if (!response.ok) throw new Error(`Content could not be loaded (${response.status}).`);
    return response.json();
  })
  .then(renderContent)
  .catch((error) => {
    console.error("Website content failed to load:", error);
    showToast("Website content could not be loaded. Please try again later.");
  });
