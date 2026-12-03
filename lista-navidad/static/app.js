(() => {
  const state = {
    gifts: [],
    selectedPerson: "ALL",
    searchQuery: "",
    deletingId: null,
  };

  const BADGE_PALETTE = [
    { bg: "#e8f3ee", fg: "#154734", avatar: "#1b5e45" },
    { bg: "#fcecee", fg: "#9c1f31", avatar: "#b8293d" },
    { bg: "#fbf3e0", fg: "#8a5f13", avatar: "#c48a20" },
    { bg: "#eaf1fb", fg: "#1f4b82", avatar: "#2c64a8" },
    { bg: "#f3ecfa", fg: "#5a3285", avatar: "#7645ab" },
    { bg: "#e8f5f3", fg: "#165952", avatar: "#1e7a70" },
  ];

  // DOM elements
  const giftForm = document.getElementById("giftForm");
  const personInput = document.getElementById("personInput");
  const giftInput = document.getElementById("giftInput");
  const notesInput = document.getElementById("notesInput");
  const formError = document.getElementById("formError");
  const submitBtn = document.getElementById("submitBtn");
  const peopleDatalist = document.getElementById("peopleDatalist");

  const giftCountEl = document.getElementById("giftCount");
  const peopleCountEl = document.getElementById("peopleCount");
  const searchInput = document.getElementById("searchInput");
  const filterPills = document.getElementById("filterPills");
  const giftsGrid = document.getElementById("giftsGrid");
  const emptyState = document.getElementById("emptyState");
  const emptyTitle = document.getElementById("emptyTitle");
  const emptyDesc = document.getElementById("emptyDesc");

  const liveStatus = document.getElementById("liveStatus");
  const liveStatusText = document.getElementById("liveStatusText");
  const shareBtn = document.getElementById("shareBtn");

  // Edit modal
  const editModal = document.getElementById("editModal");
  const editForm = document.getElementById("editForm");
  const editId = document.getElementById("editId");
  const editPerson = document.getElementById("editPerson");
  const editGift = document.getElementById("editGift");
  const editNotes = document.getElementById("editNotes");
  const editError = document.getElementById("editError");
  const saveEditBtn = document.getElementById("saveEditBtn");
  const closeEditModal = document.getElementById("closeEditModal");
  const cancelEditBtn = document.getElementById("cancelEditBtn");

  // Delete modal
  const deleteModal = document.getElementById("deleteModal");
  const deleteModalDesc = document.getElementById("deleteModalDesc");
  const closeDeleteModal = document.getElementById("closeDeleteModal");
  const cancelDeleteBtn = document.getElementById("cancelDeleteBtn");
  const confirmDeleteBtn = document.getElementById("confirmDeleteBtn");

  const toastEl = document.getElementById("toast");
  let toastTimer = null;

  // Restore last used name for convenience
  const savedName = localStorage.getItem("navidad_last_person");
  if (savedName) {
    personInput.value = savedName;
  }

  function showToast(message) {
    toastEl.textContent = message;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.classList.remove("show");
    }, 2600);
  }

  function colorForPerson(name) {
    let hash = 0;
    const key = name.trim().toLowerCase();
    for (let i = 0; i < key.length; i++) {
      hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
    }
    return BADGE_PALETTE[hash % BADGE_PALETTE.length];
  }

  function formatRelativeTime(isoString) {
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return "";
    const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
    if (diffSec < 45) return "Ahora mismo";
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `Hace ${diffMin} min`;
    const diffHours = Math.floor(diffMin / 60);
    if (diffHours < 24) return `Hace ${diffHours} h`;
    return date.toLocaleDateString("es-ES", { day: "numeric", month: "short" });
  }

  function renderNotesWithLinks(container, text) {
    const urlRegex = /(https?:\/\/[^\s]+)/g;
    const parts = text.split(urlRegex);
    parts.forEach((part) => {
      if (urlRegex.test(part)) {
        const a = document.createElement("a");
        a.href = part;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.textContent = part;
        container.appendChild(a);
      } else {
        container.appendChild(document.createTextNode(part));
      }
      urlRegex.lastIndex = 0;
    });
  }

  function getPeopleSummary() {
    const map = new Map();
    for (const item of state.gifts) {
      const key = item.person.trim().toLowerCase();
      if (!map.has(key)) {
        map.set(key, { key, label: item.person.trim(), count: 0 });
      }
      map.get(key).count += 1;
    }
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label, "es"));
  }

  function updateStatsAndDatalist(people) {
    giftCountEl.textContent = String(state.gifts.length);
    peopleCountEl.textContent = String(people.length);

    peopleDatalist.innerHTML = "";
    for (const p of people) {
      const opt = document.createElement("option");
      opt.value = p.label;
      peopleDatalist.appendChild(opt);
    }
  }

  function renderFilterPills(people) {
    if (
      state.selectedPerson !== "ALL" &&
      !people.some((p) => p.key === state.selectedPerson)
    ) {
      state.selectedPerson = "ALL";
    }

    filterPills.innerHTML = "";
    if (people.length === 0) return;

    const allBtn = document.createElement("button");
    allBtn.type = "button";
    allBtn.className = `filter-pill${state.selectedPerson === "ALL" ? " active" : ""}`;
    allBtn.innerHTML = `Todos <span class="pill-count">${state.gifts.length}</span>`;
    allBtn.addEventListener("click", () => {
      state.selectedPerson = "ALL";
      render();
    });
    filterPills.appendChild(allBtn);

    for (const person of people) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `filter-pill${state.selectedPerson === person.key ? " active" : ""}`;
      const labelSpan = document.createElement("span");
      labelSpan.textContent = person.label;
      const countSpan = document.createElement("span");
      countSpan.className = "pill-count";
      countSpan.textContent = String(person.count);
      btn.appendChild(labelSpan);
      btn.appendChild(countSpan);
      btn.addEventListener("click", () => {
        state.selectedPerson = person.key;
        render();
      });
      filterPills.appendChild(btn);
    }
  }

  function getFilteredGifts() {
    const q = state.searchQuery.trim().toLowerCase();
    return state.gifts.filter((item) => {
      if (
        state.selectedPerson !== "ALL" &&
        item.person.trim().toLowerCase() !== state.selectedPerson
      ) {
        return false;
      }
      if (!q) return true;
      return (
        item.person.toLowerCase().includes(q) ||
        item.gift.toLowerCase().includes(q) ||
        (item.notes || "").toLowerCase().includes(q)
      );
    });
  }

  function createGiftCard(item) {
    const palette = colorForPerson(item.person);
    const card = document.createElement("article");
    card.className = "gift-card";
    card.dataset.id = String(item.id);

    const top = document.createElement("div");
    top.className = "card-top";

    const badge = document.createElement("span");
    badge.className = "person-badge";
    badge.style.background = palette.bg;
    badge.style.color = palette.fg;

    const avatar = document.createElement("span");
    avatar.className = "person-avatar";
    avatar.style.background = palette.avatar;
    avatar.textContent = item.person.trim().charAt(0).toUpperCase() || "?";

    const nameEl = document.createElement("span");
    nameEl.className = "person-name";
    nameEl.textContent = item.person;

    badge.appendChild(avatar);
    badge.appendChild(nameEl);

    const timeEl = document.createElement("span");
    timeEl.className = "card-time";
    const edited = item.updated_at && item.updated_at !== item.created_at;
    timeEl.textContent = edited
      ? `Editado · ${formatRelativeTime(item.updated_at)}`
      : formatRelativeTime(item.created_at);

    top.appendChild(badge);
    top.appendChild(timeEl);

    const title = document.createElement("h3");
    title.className = "gift-title";
    title.textContent = item.gift;

    card.appendChild(top);
    card.appendChild(title);

    if (item.notes && item.notes.trim()) {
      const notes = document.createElement("p");
      notes.className = "gift-notes";
      renderNotesWithLinks(notes, item.notes.trim());
      card.appendChild(notes);
    }

    const actions = document.createElement("div");
    actions.className = "card-actions";

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "card-btn";
    editBtn.innerHTML = `
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M12 20h9"/>
        <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>
      </svg>
      Editar
    `;
    editBtn.addEventListener("click", () => openEditModal(item));

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "card-btn card-btn-delete";
    deleteBtn.innerHTML = `
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M3 6h18"/>
        <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/>
        <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>
      </svg>
      Borrar
    `;
    deleteBtn.addEventListener("click", () => openDeleteModal(item));

    actions.appendChild(editBtn);
    actions.appendChild(deleteBtn);
    card.appendChild(actions);

    return card;
  }

  function render() {
    const people = getPeopleSummary();
    updateStatsAndDatalist(people);
    renderFilterPills(people);

    const filtered = getFilteredGifts();
    giftsGrid.innerHTML = "";

    if (filtered.length === 0) {
      emptyState.hidden = false;
      if (state.gifts.length === 0) {
        emptyTitle.textContent = "Todavía no hay regalos en la lista";
        emptyDesc.textContent = "Sé la primera persona en escribir qué te gustaría recibir esta Navidad.";
      } else {
        emptyTitle.textContent = "No encontramos coincidencias";
        emptyDesc.textContent = "Prueba limpiando el filtro o buscando con otra palabra.";
      }
      return;
    }

    emptyState.hidden = true;
    const fragment = document.createDocumentFragment();
    for (const item of filtered) {
      fragment.appendChild(createGiftCard(item));
    }
    giftsGrid.appendChild(fragment);
  }

  async function fetchGifts() {
    try {
      const res = await fetch("/api/gifts", { cache: "no-store" });
      if (!res.ok) throw new Error("No se pudo cargar la lista.");
      const data = await res.json();
      state.gifts = Array.isArray(data.gifts) ? data.gifts : [];
      render();
    } catch (err) {
      console.error(err);
    }
  }

  // Create gift
  giftForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    formError.hidden = true;

    const person = personInput.value.trim();
    const gift = giftInput.value.trim();
    const notes = notesInput.value.trim();

    if (!person || !gift) {
      formError.textContent = "Escribe tu nombre y el regalo que deseas.";
      formError.hidden = false;
      return;
    }

    submitBtn.disabled = true;
    try {
      const res = await fetch("/api/gifts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ person, gift, notes }),
      });
      const data = await res.json();
      if (!res.ok) {
        formError.textContent = data.error || "No se pudo guardar el regalo.";
        formError.hidden = false;
        return;
      }

      localStorage.setItem("navidad_last_person", person);
      giftInput.value = "";
      notesInput.value = "";
      giftInput.focus();
      await fetchGifts();
      showToast("Regalo agregado a la lista");
    } catch (err) {
      formError.textContent = "Error de conexión. Intenta de nuevo.";
      formError.hidden = false;
    } finally {
      submitBtn.disabled = false;
    }
  });

  // Edit modal logic
  function openEditModal(item) {
    editId.value = String(item.id);
    editPerson.value = item.person;
    editGift.value = item.gift;
    editNotes.value = item.notes || "";
    editError.hidden = true;
    editModal.hidden = false;
    editGift.focus();
  }

  function closeEdit() {
    editModal.hidden = true;
  }

  closeEditModal.addEventListener("click", closeEdit);
  cancelEditBtn.addEventListener("click", closeEdit);
  editModal.addEventListener("click", (e) => {
    if (e.target === editModal) closeEdit();
  });

  editForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    editError.hidden = true;

    const id = editId.value;
    const person = editPerson.value.trim();
    const gift = editGift.value.trim();
    const notes = editNotes.value.trim();

    if (!person || !gift) {
      editError.textContent = "El nombre y el regalo son obligatorios.";
      editError.hidden = false;
      return;
    }

    saveEditBtn.disabled = true;
    try {
      const res = await fetch(`/api/gifts/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ person, gift, notes }),
      });
      const data = await res.json();
      if (!res.ok) {
        editError.textContent = data.error || "No se pudo actualizar.";
        editError.hidden = false;
        return;
      }
      closeEdit();
      await fetchGifts();
      showToast("Cambios guardados");
    } catch (err) {
      editError.textContent = "Error de conexión. Intenta de nuevo.";
      editError.hidden = false;
    } finally {
      saveEditBtn.disabled = false;
    }
  });

  // Delete modal logic
  function openDeleteModal(item) {
    state.deletingId = item.id;
    deleteModalDesc.textContent = `Se eliminará "${item.gift}" de ${item.person} para todas las personas.`;
    deleteModal.hidden = false;
  }

  function closeDelete() {
    state.deletingId = null;
    deleteModal.hidden = true;
  }

  closeDeleteModal.addEventListener("click", closeDelete);
  cancelDeleteBtn.addEventListener("click", closeDelete);
  deleteModal.addEventListener("click", (e) => {
    if (e.target === deleteModal) closeDelete();
  });

  confirmDeleteBtn.addEventListener("click", async () => {
    if (state.deletingId == null) return;
    const id = state.deletingId;
    confirmDeleteBtn.disabled = true;
    try {
      const res = await fetch(`/api/gifts/${id}`, { method: "DELETE" });
      if (res.ok) {
        closeDelete();
        await fetchGifts();
        showToast("Regalo borrado");
      } else {
        showToast("No se pudo borrar el regalo");
      }
    } catch (err) {
      showToast("Error de conexión");
    } finally {
      confirmDeleteBtn.disabled = false;
    }
  });

  // Keyboard shortcuts
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!editModal.hidden) closeEdit();
      if (!deleteModal.hidden) closeDelete();
    }
  });

  // Search
  searchInput.addEventListener("input", () => {
    state.searchQuery = searchInput.value;
    render();
  });

  // Copy link
  shareBtn.addEventListener("click", async () => {
    const url = window.location.href;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const temp = document.createElement("input");
        temp.value = url;
        document.body.appendChild(temp);
        temp.select();
        document.execCommand("copy");
        document.body.removeChild(temp);
      }
      showToast("Enlace copiado para compartir");
    } catch {
      showToast("Copia el enlace desde la barra del navegador");
    }
  });

  // Live updates via Server-Sent Events
  function connectEvents() {
    const source = new EventSource("/api/events");

    source.addEventListener("connected", () => {
      liveStatus.classList.add("connected");
      liveStatusText.textContent = "En vivo";
    });

    source.addEventListener("update", () => {
      fetchGifts();
    });

    source.onerror = () => {
      liveStatus.classList.remove("connected");
      liveStatusText.textContent = "Reconectando...";
    };
  }

  fetchGifts();
  connectEvents();
})();
