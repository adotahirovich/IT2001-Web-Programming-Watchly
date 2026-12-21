const viewCache = new Map();
let currentRole = 'guest';
let currentUser = null;
let exchangeRateResult = null;
let exchangeRequestId = 0;
let productsCache = [];

const validPages = ['home', 'products', 'cart', 'external-api', 'login', 'register', 'orders', 'admin'];

function normalizeEmail(email) {
    return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, character => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character]);
}

document.addEventListener('DOMContentLoaded', () => {
    currentUser = WatchlyApi.getUser();
    currentRole = currentUser?.role_id
        ? (currentUser.role_id === 1 ? 'admin' : 'customer')
        : 'guest';

    renderRoleNavigation();
    updateCartCount();

    window.addEventListener('watchly:unauthorized', () => {
        currentUser = null;
        currentRole = 'guest';
        renderRoleNavigation();
        showFormMessage('login-form', 'Your session has expired. Please log in again.', 'warning');
        showPage('login');
    });

    const requestedPage = new URLSearchParams(window.location.search).get('page');
    showPage(validPages.includes(requestedPage) ? requestedPage : 'home');
});

async function showPage(pageId) {
    const appView = document.getElementById('app-view');
    if (!appView) return;
    if (!validPages.includes(pageId)) pageId = 'home';

    if ((pageId === 'orders' || pageId === 'cart') && currentRole === 'guest') pageId = 'login';
    if (pageId === 'admin' && currentRole !== 'admin') {
        appView.innerHTML = '<div class="alert alert-warning">Administrator access is required.</div>';
        return;
    }
    if ((pageId === 'login' || pageId === 'register') && currentRole !== 'guest') {
        pageId = currentRole === 'admin' ? 'admin' : 'products';
    }

    try {
        if (!viewCache.has(pageId)) {
            const response = await fetch(`views/${pageId}.html?v=milestone4-reviews-20261221`, { cache: 'no-store' });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            viewCache.set(pageId, await response.text());
        }

        appView.innerHTML = viewCache.get(pageId);
        appView.querySelector(`#page-${pageId}`)?.classList.remove('d-none');

        document.querySelectorAll('.nav-item-link').forEach(link => link.classList.remove('active'));
        const activeNav = document.getElementById(`nav-${pageId}`);
        if (activeNav) activeNav.classList.add('active');

        renderRoleNavigation();
        if (pageId === 'cart') renderCart();
        if (pageId === 'orders') renderOrders();
        if (pageId === 'products') renderProducts();
        if (pageId === 'admin') renderAdminDashboard();
        if (pageId === 'external-api') {
            const currency = document.getElementById('currency-select')?.value || 'EUR';
            convertPrices(currency);
        }
        window.scrollTo(0, 0);
    } catch (error) {
        console.error(`Could not load view "${pageId}":`, error);
        appView.innerHTML = `
            <div class="alert alert-danger" role="alert">
                This page could not be loaded. Run the frontend through XAMPP/Apache or VS Code Live Server,
                rather than opening index.html directly with file://.
            </div>`;
    }
}

function renderRoleNavigation() {
    document.querySelectorAll('.guest-only').forEach(el => {
        el.classList.toggle('d-none', currentRole !== 'guest');
    });
    document.querySelectorAll('.user-only').forEach(el => {
        el.classList.toggle('d-none', currentRole === 'guest');
    });
    document.querySelectorAll('.admin-only').forEach(el => {
        el.classList.toggle('d-none', currentRole !== 'admin');
    });
    document.querySelectorAll('.logout-only').forEach(el => {
        el.classList.toggle('d-none', currentRole === 'guest');
    });

    const roleLabel = document.getElementById('current-role-label');
    if (roleLabel) {
        roleLabel.textContent = currentRole === 'admin' ? 'Administrator' : currentRole === 'customer' ? 'Customer' : 'Guest';
    }
}

function switchRole(role) {
    if (role === 'guest') logout();
    else showPage('products');
}

function showFormMessage(formId, message, type = 'danger') {
    const form = document.getElementById(formId);
    if (!form) return;
    let box = form.querySelector('.form-feedback');
    if (!box) {
        box = document.createElement('div');
        box.className = 'form-feedback alert mt-3 mb-0';
        box.setAttribute('role', 'alert');
        form.appendChild(box);
    }
    box.className = `form-feedback alert alert-${type} mt-3 mb-0`;
    box.textContent = message;
}

async function handleLogin(event) {
    event.preventDefault();
    const email = (document.getElementById('login-email')?.value || '').trim().toLowerCase();
    const password = document.getElementById('login-password')?.value || '';
    if (!email || !password) return showFormMessage('login-form', 'Enter your email and password.');

    try {
        const result = await WatchlyApi.login(email, password);
        WatchlyApi.saveSession(result);
        currentUser = result.user;
        currentRole = String(result.user.role_id) === '1' ? 'admin' : 'customer';
        renderRoleNavigation();
        showPage(currentRole === 'admin' ? 'admin' : 'products');
    } catch (error) {
        showFormMessage('login-form', error.message, 'danger');
    }
}

async function handleRegister(event) {
    event.preventDefault();
    const name = (document.getElementById('reg-name')?.value || '').trim();
    const email = (document.getElementById('reg-email')?.value || '').trim().toLowerCase();
    const password = document.getElementById('reg-password')?.value || '';
    if (!name || !email || password.length < 8) {
        return showFormMessage('register-form', 'Enter your name, a valid email, and a password of at least 8 characters.');
    }

    try {
        const result = await WatchlyApi.register(name, email, password);
        WatchlyApi.saveSession(result);
        currentUser = result.user;
        currentRole = 'customer';
        renderRoleNavigation();
        showPage('products');
    } catch (error) {
        showFormMessage('register-form', error.message, 'danger');
    }
}

function logout() {
    WatchlyApi.clearSession();
    currentUser = null;
    currentRole = 'guest';
    renderRoleNavigation();
    window.history.replaceState({}, '', window.location.pathname);
    showPage('home');
}

function filterCategory(category) {
    document.querySelectorAll('.product-item').forEach(item => {
        const matches = category === 'all' || item.dataset.category === category;
        item.classList.toggle('d-none', !matches);
    });
    document.querySelectorAll('[onclick^="filterCategory"]').forEach(button => {
        button.classList.toggle('active', button.getAttribute('onclick') === `filterCategory('${category}')`);
    });
}

async function addToCart(productId) {
    if (currentRole === 'guest') {
        showPage('login');
        return;
    }

    try {
        const cart = await WatchlyApi.list('cart');
        const existing = cart.find(item => Number(item.product_id) === Number(productId));
        if (existing) {
            await WatchlyApi.update('cart', existing.id, { quantity: Number(existing.quantity) + 1 });
        } else {
            await WatchlyApi.create('cart', { product_id: Number(productId), quantity: 1 });
        }
        await updateCartCount();
    } catch (error) {
        alert(error.message);
    }
}

async function readCart() {
    if (currentRole === 'guest') return [];
    try {
        return await WatchlyApi.list('cart');
    } catch (error) {
        if (error.status !== 401) alert(error.message);
        return [];
    }
}

async function updateCartCount() {
    const badge = document.getElementById('cart-count');
    if (!badge) return;
    const cart = await readCart();
    badge.textContent = String(cart.reduce((total, item) => total + Number(item.quantity), 0));
}

async function renderCart() {
    const itemsContainer = document.getElementById('cart-items');
    if (!itemsContainer) return;

    const cart = await readCart();
    const isEmpty = cart.length === 0;
    document.getElementById('cart-empty')?.classList.toggle('d-none', !isEmpty);
    document.getElementById('cart-content')?.classList.toggle('d-none', isEmpty);
    document.getElementById('checkout-panel')?.classList.toggle('d-none', isEmpty);

    const productIds = [...new Set(cart.map(item => Number(item.product_id)))];
    const products = await Promise.all(productIds.map(id => WatchlyApi.get('products', id).catch(() => null)));
    const productMap = new Map(products.filter(Boolean).map(product => [Number(product.id), product]));

    itemsContainer.innerHTML = cart.map(item => {
        const product = productMap.get(Number(item.product_id));
        const name = product?.name || `Product #${item.product_id}`;
        const price = Number(product?.price || 0);
        return `
        <tr>
            <td>${escapeHtml(name)}</td>
            <td>${price.toFixed(2)} EUR</td>
            <td>
                <div class="btn-group btn-group-sm" role="group">
                    <button class="btn btn-outline-secondary" onclick="changeCartQuantity(${item.id}, -1)">−</button>
                    <span class="btn btn-outline-secondary disabled">${item.quantity}</span>
                    <button class="btn btn-outline-secondary" onclick="changeCartQuantity(${item.id}, 1)">+</button>
                </div>
            </td>
            <td>${(price * Number(item.quantity)).toFixed(2)} EUR</td>
            <td><button class="btn btn-sm btn-outline-danger" onclick="removeFromCart(${item.id})"><i class="fa-solid fa-trash"></i></button></td>
        </tr>`;
    }).join('');

    const total = cart.reduce((sum, item) => {
        const price = Number(productMap.get(Number(item.product_id))?.price || 0);
        return sum + price * Number(item.quantity);
    }, 0);
    document.getElementById('cart-total').textContent = `${total.toFixed(2)} EUR`;
    await updateCartCount();
}

async function changeCartQuantity(cartId, change) {
    try {
        const cart = await WatchlyApi.list('cart');
        const item = cart.find(entry => Number(entry.id) === Number(cartId));
        if (!item) return;
        const quantity = Number(item.quantity) + change;
        if (quantity < 1) await WatchlyApi.remove('cart', cartId);
        else await WatchlyApi.update('cart', cartId, { quantity });
        await renderCart();
    } catch (error) {
        alert(error.message);
    }
}

async function removeFromCart(cartId) {
    try {
        await WatchlyApi.remove('cart', cartId);
        await renderCart();
    } catch (error) {
        alert(error.message);
    }
}

async function clearCart() {
    try {
        const cart = await WatchlyApi.list('cart');
        await Promise.all(cart.map(item => WatchlyApi.remove('cart', item.id)));
        await renderCart();
    } catch (error) {
        alert(error.message);
    }
}

async function checkoutCart(event) {
    if (event) event.preventDefault();
    if (currentRole === 'guest') {
        showPage('login');
        return;
    }

    const form = document.getElementById('checkout-form');
    if (form && !form.checkValidity()) {
        form.reportValidity();
        return;
    }

    const address = document.getElementById('checkout-address')?.value.trim() || '';
    const city = document.getElementById('checkout-city')?.value.trim() || '';
    const phone = document.getElementById('checkout-phone')?.value.trim() || '';
    if (address.length < 5 || city.length < 2 || phone.length < 7) {
        alert('Enter a valid address, city and phone number.');
        return;
    }

    try {
        const cart = await WatchlyApi.list('cart');
        if (cart.length === 0) return;
        const items = cart.map(item => ({
            product_id: Number(item.product_id),
            quantity: Number(item.quantity)
        }));
        await WatchlyApi.create('orders', {
            items,
            delivery_address: address,
            delivery_city: city,
            delivery_phone: phone
        });
        await Promise.all(cart.map(item => WatchlyApi.remove('cart', item.id)));
        await updateCartCount();
        showPage('orders');
    } catch (error) {
        alert(error.message);
    }
}

async function renderOrders() {
    const tableBody = document.getElementById('orders-list');
    const emptyMessage = document.getElementById('orders-empty');
    if (!tableBody || !emptyMessage) return;

    try {
        const orders = await WatchlyApi.list('orders');
        emptyMessage.classList.toggle('d-none', orders.length > 0);
        tableBody.closest('table').classList.toggle('d-none', orders.length === 0);
        tableBody.innerHTML = orders.map(order => {
            const items = typeof order.items_json === 'string' ? JSON.parse(order.items_json) : [];
            return `<tr>
                <td>${escapeHtml(order.id)}</td>
                <td>${new Date(order.created_at).toLocaleDateString('en-GB')}</td>
                <td><span class="badge ${order.status === 'pending' ? 'bg-warning text-dark' : order.status === 'cancelled' ? 'bg-danger' : 'bg-success'}">${escapeHtml(order.status)}</span></td>
                <td>${Number(order.total).toFixed(2)} EUR</td>
                <td>${items.map(item => `${escapeHtml(item.name)} × ${Number(item.quantity)}`).join('<br>')}</td>
            </tr>`;
        }).join('');
    } catch (error) {
        emptyMessage.className = 'alert alert-danger';
        emptyMessage.textContent = error.message;
        emptyMessage.classList.remove('d-none');
    }
}

function convertPrices(currency) {
    const statusBox = document.getElementById('currency-status');
    if (!statusBox) return;
    const requestId = ++exchangeRequestId;
    const amountInput = document.getElementById('currency-amount');
    const amount = Number(amountInput?.value);
    if (!Number.isFinite(amount) || amount < 0) {
        exchangeRateResult = null;
        applyExchangeRateToProductPrices();
        statusBox.className = 'alert alert-danger mb-0';
        statusBox.textContent = 'Enter a valid amount greater than or equal to zero.';
        return;
    }

    statusBox.className = 'alert alert-info mb-0';
    statusBox.textContent = 'Loading the latest exchange rate…';

    WatchlyApi.exchangeRate('EUR', currency, amount)
        .then(result => {
            if (
                !result ||
                result.base !== 'EUR' ||
                result.quote !== currency ||
                !Number.isFinite(Number(result.rate)) ||
                !Number.isFinite(Number(result.converted_amount)) ||
                typeof result.date !== 'string'
            ) {
                throw new Error('The exchange-rate service returned incomplete conversion data.');
            }
            return result;
        })
        .then(result => {
            if (requestId !== exchangeRequestId || !document.getElementById('currency-status')) return;
            exchangeRateResult = result;
            statusBox.className = 'alert alert-success mb-0';
            statusBox.textContent =
                `${formatCurrency(result.amount, 'EUR')} = ${formatCurrency(result.converted_amount, currency)} ` +
                `(1 EUR = ${formatCurrency(result.rate, currency)}; rate date: ${result.date}).`;
            applyExchangeRateToProductPrices();
        })
        .catch(error => {
            if (requestId !== exchangeRequestId || !document.getElementById('currency-status')) return;
            console.error('Could not load exchange rate:', error);
            exchangeRateResult = null;
            applyExchangeRateToProductPrices();
            statusBox.className = 'alert alert-danger mb-0';
            statusBox.textContent = `Currency conversion is unavailable: ${error.message}`;
        });
}

function formatCurrency(amount, currency) {
    return new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    }).format(Number(amount));
}

function applyExchangeRateToProductPrices() {
    document.querySelectorAll('.product-price[data-base-price]').forEach(priceElement => {
        const basePrice = Number(priceElement.dataset.basePrice);
        if (Number.isFinite(basePrice)) {
            const convertedPrice = exchangeRateResult
                ? formatCurrency(basePrice * Number(exchangeRateResult.rate), exchangeRateResult.quote)
                : formatCurrency(basePrice, 'EUR');
            priceElement.textContent = convertedPrice;
        }
    });
}

async function renderProducts() {
    const grid = document.getElementById('products-grid');
    const status = document.getElementById('products-status');
    if (!grid || !status) return;

    try {
        productsCache = await WatchlyApi.list('products');
        const reviews = await WatchlyApi.list('reviews').catch(() => []);
        status.classList.add('d-none');
        grid.innerHTML = productsCache.map(product => {
            const category = escapeHtml(product.category);
            const icon = product.category === 'Nakit' ? 'fa-gem' : 'fa-clock';
            const productReviews = reviews.filter(review => Number(review.product_id) === Number(product.id));
            const averageRating = productReviews.length
                ? productReviews.reduce((sum, review) => sum + Number(review.rating), 0) / productReviews.length
                : 0;
            const imageUrl = typeof product.image_url === 'string' ? product.image_url.trim() : '';
            const imageHtml = imageUrl
                ? `<button type="button" class="product-image-button" data-image-url="${escapeHtml(imageUrl)}" data-product-name="${escapeHtml(product.name)}" onclick="openProductImageModal(this.dataset.imageUrl, this.dataset.productName)" aria-label="View full image for ${escapeHtml(product.name)}"><img src="${escapeHtml(imageUrl)}" class="card-img-top product-image" alt="${escapeHtml(product.name)}" onerror="this.style.display='none'; this.parentElement.classList.add('product-image-fallback')"><span class="product-image-fallback-icon d-none"><i class="fa-solid ${icon} fs-1"></i></span></button>`
                  + `<div class="card-img-top bg-light align-items-center justify-content-center p-5 text-secondary d-none" style="height:220px"><i class="fa-solid ${icon} fs-1"></i></div>`
                : `<div class="card-img-top bg-light d-flex align-items-center justify-content-center p-5 text-secondary" style="height:220px"><i class="fa-solid ${icon} fs-1"></i></div>`;
            return `<div class="col-md-6 col-lg-4 product-item" data-category="${category}">
                <div class="card h-100 border-0 shadow-sm product-card">
                    <span class="badge ${product.category === 'Nakit' ? 'bg-warning text-dark' : 'bg-dark'} position-absolute top-0 end-0 m-3">${category}</span>
                    ${imageHtml}
                    <div class="card-body d-flex flex-column">
                        <h5 class="card-title fw-bold">${escapeHtml(product.name)}</h5>
                        <p class="card-text text-muted small flex-grow-1">Stock: ${escapeHtml(product.stock)} units</p>
                        <button type="button" class="btn btn-link text-warning p-0 text-decoration-none text-start mb-2" onclick="openReviewModal(${Number(product.id)}, '${escapeHtml(product.name).replace(/'/g, '&#39;')}')">
                            ${renderStars(averageRating)} <span class="text-muted small">(${productReviews.length})</span>
                        </button>
                        <div class="d-flex justify-content-between align-items-center mt-3">
                            <span class="fs-4 fw-bold text-dark product-price" data-base-price="${Number(product.price)}">${Number(product.price).toFixed(2)} EUR</span>
                            <button class="btn btn-dark btn-sm" onclick="addToCart(${Number(product.id)})" ${Number(product.stock) < 1 ? 'disabled' : ''}><i class="fa-solid fa-cart-plus me-1"></i>Add</button>
                        </div>
                    </div>
                </div>
            </div>`;
        }).join('');
        applyExchangeRateToProductPrices();
    } catch (error) {
        status.className = 'alert alert-danger';
        status.textContent = error.message;
    }
}

async function renderAdminDashboard() {
    try {
        const [products, orders, users, reviews] = await Promise.all([
            WatchlyApi.list('products'),
            WatchlyApi.list('orders'),
            WatchlyApi.list('users'),
            WatchlyApi.list('reviews')
        ]);
        document.getElementById('admin-product-count').textContent = products.length;
        document.getElementById('admin-order-count').textContent = orders.length;
        document.getElementById('admin-user-count').textContent = users.length;
        document.getElementById('admin-review-count').textContent = reviews.length;
        document.getElementById('admin-add-button').innerHTML = '<i class="fa-solid fa-plus me-1"></i>Add Product';
        document.getElementById('admin-add-button').setAttribute('onclick', 'openAddProductModal()');
        await renderAdminProducts();
    } catch (error) {
        const status = document.getElementById('admin-status');
        status.className = 'alert alert-danger';
        status.textContent = error.message;
        status.classList.remove('d-none');
    }
}

async function renderAdminProducts() {
    try {
        const products = await WatchlyApi.list('products');
        document.getElementById('admin-table-head').innerHTML = '<tr><th>ID</th><th>Image</th><th>Name</th><th>Category</th><th>Price</th><th>Stock</th><th>Actions</th></tr>';
        document.getElementById('admin-table-body').innerHTML = products.map(product => `<tr>
            <td>${product.id}</td>
            <td>${product.image_url ? `<img src="${escapeHtml(product.image_url)}" alt="${escapeHtml(product.name)}" class="admin-product-image" onerror="this.style.display='none'">` : '<span class="text-muted">-</span>'}</td>
            <td>${escapeHtml(product.name)}</td><td>${escapeHtml(product.category)}</td>
            <td>${Number(product.price).toFixed(2)} EUR</td><td>${product.stock}</td>
            <td><button class="btn btn-sm btn-outline-primary me-1" onclick="editProduct(${product.id})"><i class="fa-solid fa-pen"></i></button>
            <button class="btn btn-sm btn-outline-danger" onclick="deleteEntity('products', ${product.id})"><i class="fa-solid fa-trash"></i></button></td>
        </tr>`).join('');
    } catch (error) {
        showAdminStatus(error.message);
    }
}

async function renderAdminEntity(entity) {
    const addButton = document.getElementById('admin-add-button');
    if (addButton) {
        if (entity === 'users') {
            addButton.innerHTML = '<i class="fa-solid fa-plus me-1"></i>Add User';
            addButton.setAttribute('onclick', 'openUserModal()');
        } else if (entity === 'roles') {
            addButton.innerHTML = '<i class="fa-solid fa-plus me-1"></i>Add Role';
            addButton.setAttribute('onclick', 'openRoleModal()');
        } else {
            addButton.innerHTML = '<i class="fa-solid fa-plus me-1"></i>Admin Action';
            addButton.setAttribute('onclick', 'showAdminStatus(\'Use the table controls for this entity.\')');
        }
    }
    try {
        const rows = await WatchlyApi.list(entity);
        const head = document.getElementById('admin-table-head');
        const body = document.getElementById('admin-table-body');
        if (!rows.length) {
            head.innerHTML = '<tr><th>Data</th></tr>';
            body.innerHTML = '<tr><td>No records found.</td></tr>';
            return;
        }
        const columns = Object.keys(rows[0]).filter(column => column !== 'password_hash');
        head.innerHTML = `<tr>${columns.map(column => `<th>${escapeHtml(column)}</th>`).join('')}<th>Actions</th></tr>`;
        body.innerHTML = rows.map(row => {
            const statusColumn = entity === 'orders'
                ? `<select class="form-select form-select-sm" onchange="updateOrderStatus(${row.id}, this.value)">
                    ${['pending', 'paid', 'shipped', 'cancelled'].map(status => `<option value="${status}" ${row.status === status ? 'selected' : ''}>${status}</option>`).join('')}
                    </select>`
                : '';
            const editButton = entity === 'users'
                ? `<button class="btn btn-sm btn-outline-primary me-1" onclick="openUserModal(${row.id})"><i class="fa-solid fa-pen"></i></button>`
                : entity === 'roles'
                    ? `<button class="btn btn-sm btn-outline-primary me-1" onclick="openRoleModal(${row.id})"><i class="fa-solid fa-pen"></i></button>`
                    : '';
            return `<tr>${columns.map(column => `<td>${column === 'status' && entity === 'orders' ? statusColumn : escapeHtml(typeof row[column] === 'object' ? JSON.stringify(row[column]) : row[column])}</td>`).join('')}
                <td>${editButton}<button class="btn btn-sm btn-outline-danger" onclick="deleteEntity('${entity}', ${row.id})"><i class="fa-solid fa-trash"></i></button></td></tr>`;
        }).join('');
    } catch (error) {
        showAdminStatus(error.message);
    }
}

function openProductImageModal(imageUrl, productName) {
    let modal = document.getElementById('product-image-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.innerHTML = `
            <div class="modal fade" id="product-image-modal" tabindex="-1" aria-hidden="true">
                <div class="modal-dialog modal-dialog-centered modal-xl">
                    <div class="modal-content">
                        <div class="modal-header">
                            <h5 class="modal-title" id="product-image-modal-title"></h5>
                            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
                        </div>
                        <div class="modal-body text-center bg-dark p-2">
                            <img id="product-lightbox-image" class="product-lightbox-image" alt="">
                        </div>
                    </div>
                </div>
            </div>`;
        document.body.appendChild(modal.firstElementChild);
        modal = document.getElementById('product-image-modal');
    }

    document.getElementById('product-image-modal-title').textContent = productName || 'Product image';
    const image = document.getElementById('product-lightbox-image');
    image.src = imageUrl;
    image.alt = productName || 'Product image';
    bootstrap.Modal.getOrCreateInstance(modal).show();
}

function renderStars(rating) {
    const rounded = Math.round(Number(rating) || 0);
    return Array.from({ length: 5 }, (_, index) =>
        `<i class="fa-${index < rounded ? 'solid' : 'regular'} fa-star review-star"></i>`
    ).join('');
}

async function openReviewModal(productId, productName) {
    let modal = document.getElementById('review-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.innerHTML = `
            <div class="modal fade" id="review-modal" tabindex="-1" aria-hidden="true">
                <div class="modal-dialog modal-dialog-centered modal-lg">
                    <div class="modal-content">
                        <div class="modal-header">
                            <h5 class="modal-title" id="review-modal-title">Reviews</h5>
                            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
                        </div>
                        <div class="modal-body">
                            <div id="review-list" class="mb-4"></div>
                            <form id="review-form">
                                <h6 class="fw-bold mb-3">Leave a review</h6>
                                <div class="mb-3">
                                    <label class="form-label" for="review-rating">Rating</label>
                                    <select id="review-rating" class="form-select" required>
                                        <option value="5">5 - Excellent</option>
                                        <option value="4">4 - Very good</option>
                                        <option value="3">3 - Good</option>
                                        <option value="2">2 - Fair</option>
                                        <option value="1">1 - Poor</option>
                                    </select>
                                </div>
                                <div class="mb-3">
                                    <label class="form-label" for="review-comment">Comment</label>
                                    <textarea id="review-comment" class="form-control" maxlength="1000" rows="3" placeholder="Write your opinion..."></textarea>
                                </div>
                                <button type="submit" class="btn btn-warning fw-bold" id="review-submit">Submit Review</button>
                                <button type="button" class="btn btn-outline-danger d-none" id="review-delete">Delete My Review</button>
                            </form>
                        </div>
                    </div>
                </div>
            </div>`;
        document.body.appendChild(modal.firstElementChild);
        modal = document.getElementById('review-modal');
        document.getElementById('review-form').addEventListener('submit', saveReviewFromModal);
        document.getElementById('review-delete').addEventListener('click', deleteMyReview);
    }

    modal.dataset.productId = String(productId);
    document.getElementById('review-modal-title').textContent = `Reviews - ${productName}`;

    if (currentRole === 'guest') {
        document.getElementById('review-form').classList.add('d-none');
        showReviewList(productId);
    } else {
        document.getElementById('review-form').classList.remove('d-none');
        showReviewList(productId);
    }

    bootstrap.Modal.getOrCreateInstance(modal).show();
}

async function showReviewList(productId) {
    const list = document.getElementById('review-list');
    if (!list) return;
    try {
        const reviews = await WatchlyApi.list('reviews');
        const productReviews = reviews.filter(review => Number(review.product_id) === Number(productId));
        const ownReview = productReviews.find(review => Number(review.user_id) === Number(currentUser?.id));

        list.innerHTML = productReviews.length
            ? productReviews.map(review => `
                <div class="review-list-item">
                    <div class="d-flex justify-content-between align-items-center">
                        <strong>${renderStars(review.rating)}</strong>
                        <small class="text-muted">User #${escapeHtml(review.user_id)}</small>
                    </div>
                    <p class="mb-0 mt-2">${escapeHtml(review.comment || '')}</p>
                </div>`).join('')
            : '<p class="text-muted mb-0">No reviews yet.</p>';

        const form = document.getElementById('review-form');
        const deleteButton = document.getElementById('review-delete');
        if (ownReview) {
            form.dataset.reviewId = String(ownReview.id);
            document.getElementById('review-rating').value = String(ownReview.rating);
            document.getElementById('review-comment').value = ownReview.comment || '';
            document.getElementById('review-submit').textContent = 'Update Review';
            deleteButton.classList.remove('d-none');
        } else {
            form.dataset.reviewId = '';
            document.getElementById('review-rating').value = '5';
            document.getElementById('review-comment').value = '';
            document.getElementById('review-submit').textContent = 'Submit Review';
            deleteButton.classList.add('d-none');
        }
    } catch (error) {
        list.innerHTML = `<div class="alert alert-danger">${escapeHtml(error.message)}</div>`;
    }
}

async function saveReviewFromModal(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const modal = document.getElementById('review-modal');
    const productId = Number(modal.dataset.productId);
    const reviewId = form.dataset.reviewId;
    const input = {
        product_id: productId,
        rating: Number(document.getElementById('review-rating').value),
        comment: document.getElementById('review-comment').value.trim()
    };

    try {
        if (reviewId) {
            await WatchlyApi.update('reviews', Number(reviewId), {
                rating: input.rating,
                comment: input.comment
            });
        } else {
            await WatchlyApi.create('reviews', input);
        }
        await showReviewList(productId);
        await renderProducts();
    } catch (error) {
        alert(error.message);
    }
}

async function deleteMyReview() {
    const reviewId = document.getElementById('review-form').dataset.reviewId;
    const productId = Number(document.getElementById('review-modal').dataset.productId);
    if (!reviewId || !confirm('Delete your review?')) return;
    try {
        await WatchlyApi.remove('reviews', Number(reviewId));
        await showReviewList(productId);
        await renderProducts();
    } catch (error) {
        alert(error.message);
    }
}

async function openUserModal(userId) {
    let user = null;
    if (userId) {
        try {
            user = await WatchlyApi.get('users', userId);
        } catch (error) {
            showAdminStatus(error.message);
            return;
        }
    }

    const roles = await WatchlyApi.list('roles').catch(() => []);
    openSimpleEntityModal({
        title: user ? 'Edit User' : 'Add User',
        submitLabel: user ? 'Update User' : 'Create User',
        fields: `
            <div class="mb-3"><label class="form-label" for="simple-name">Name</label><input id="simple-name" class="form-control" maxlength="100" value="${escapeHtml(user?.name || '')}" required></div>
            <div class="mb-3"><label class="form-label" for="simple-email">Email</label><input id="simple-email" type="email" class="form-control" maxlength="190" value="${escapeHtml(user?.email || '')}" required></div>
            <div class="mb-3"><label class="form-label" for="simple-password">Password ${user ? '(leave blank to keep)' : ''}</label><input id="simple-password" type="password" minlength="8" maxlength="72" class="form-control" ${user ? '' : 'required'}></div>
            <div class="mb-3"><label class="form-label" for="simple-role">Role</label><select id="simple-role" class="form-select" required>${roles.map(role => `<option value="${role.id}" ${Number(user?.role_id) === Number(role.id) ? 'selected' : ''}>${escapeHtml(role.name)}</option>`).join('')}</select></div>`,
        onSubmit: async () => {
            const input = {
                name: document.getElementById('simple-name').value.trim(),
                email: document.getElementById('simple-email').value.trim().toLowerCase(),
                role_id: Number(document.getElementById('simple-role').value)
            };
            const password = document.getElementById('simple-password').value;
            if (!user || password) input.password = password;

            if (user) await WatchlyApi.update('users', user.id, input);
            else await WatchlyApi.create('users', input);
        }
    });
}

async function openRoleModal(roleId) {
    let role = null;
    if (roleId) {
        try {
            role = await WatchlyApi.get('roles', roleId);
        } catch (error) {
            showAdminStatus(error.message);
            return;
        }
    }

    openSimpleEntityModal({
        title: role ? 'Edit Role' : 'Add Role',
        submitLabel: role ? 'Update Role' : 'Create Role',
        fields: `<div class="mb-3"><label class="form-label" for="simple-name">Role name</label><input id="simple-name" class="form-control" maxlength="30" value="${escapeHtml(role?.name || '')}" required></div>`,
        onSubmit: async () => {
            const input = { name: document.getElementById('simple-name').value.trim() };
            if (role) await WatchlyApi.update('roles', role.id, input);
            else await WatchlyApi.create('roles', input);
        }
    });
}

function openSimpleEntityModal(options) {
    let modal = document.getElementById('simple-entity-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.innerHTML = `
            <div class="modal fade" id="simple-entity-modal" tabindex="-1" aria-hidden="true">
                <div class="modal-dialog modal-dialog-centered">
                    <div class="modal-content">
                        <form id="simple-entity-form">
                            <div class="modal-header"><h5 class="modal-title" id="simple-entity-title"></h5><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button></div>
                            <div class="modal-body" id="simple-entity-fields"></div>
                            <div class="modal-footer"><button type="button" class="btn btn-outline-secondary" data-bs-dismiss="modal">Cancel</button><button type="submit" class="btn btn-success" id="simple-entity-submit"></button></div>
                        </form>
                    </div>
                </div>
            </div>`;
        document.body.appendChild(modal.firstElementChild);
        modal = document.getElementById('simple-entity-modal');
    }

    document.getElementById('simple-entity-title').textContent = options.title;
    document.getElementById('simple-entity-submit').textContent = options.submitLabel;
    document.getElementById('simple-entity-fields').innerHTML = options.fields;

    const form = document.getElementById('simple-entity-form');
    form.onsubmit = async event => {
        event.preventDefault();
        if (!form.checkValidity()) {
            form.reportValidity();
            return;
        }
        try {
            await options.onSubmit();
            bootstrap.Modal.getInstance(modal)?.hide();
            await renderAdminDashboard();
            await renderAdminEntity(modal.dataset.activeEntity || 'users');
        } catch (error) {
            showAdminStatus(error.message);
        }
    };

    modal.dataset.activeEntity = options.title.toLowerCase().includes('user') ? 'users' : 'roles';
    bootstrap.Modal.getOrCreateInstance(modal).show();
}

async function openAddProductModal() {
    openProductModal(null);
}

async function editProduct(id) {
    try {
        const product = await WatchlyApi.get('products', id);
        openProductModal(product);
    } catch (error) {
        showAdminStatus(error.message);
    }
}

function openProductModal(product) {
    const editing = Boolean(product);
    let modal = document.getElementById('product-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.innerHTML = `
            <div class="modal fade" id="product-modal" tabindex="-1" aria-hidden="true">
                <div class="modal-dialog modal-dialog-centered modal-lg">
                    <div class="modal-content">
                        <form id="product-form">
                            <div class="modal-header">
                                <h5 class="modal-title" id="product-modal-title">Add Product</h5>
                                <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
                            </div>
                            <div class="modal-body">
                                <div class="row g-3">
                                    <div class="col-md-8">
                                        <div class="mb-3"><label class="form-label" for="product-name">Name</label><input id="product-name" class="form-control" maxlength="150" required></div>
                                        <div class="mb-3"><label class="form-label" for="product-category">Category</label><select id="product-category" class="form-select" required><option value="Satovi">Satovi</option><option value="Nakit">Nakit</option></select></div>
                                        <div class="row g-3"><div class="col-sm-6"><label class="form-label" for="product-price">Price in EUR</label><input id="product-price" type="number" min="0" step="0.01" class="form-control" required></div><div class="col-sm-6"><label class="form-label" for="product-stock">Stock</label><input id="product-stock" type="number" min="0" step="1" class="form-control" required></div></div>
                                        <div class="mt-3"><label class="form-label" for="product-image-url">Image URL</label><input id="product-image-url" type="url" maxlength="500" class="form-control" placeholder="https://example.com/watch.jpg"></div>
                                    </div>
                                    <div class="col-md-4">
                                        <label class="form-label">Image preview</label>
                                        <div id="product-image-preview" class="product-image-preview d-flex align-items-center justify-content-center text-muted"><i class="fa-solid fa-image fs-2"></i></div>
                                    </div>
                                </div>
                            </div>
                            <div class="modal-footer">
                                <button type="button" class="btn btn-outline-secondary" data-bs-dismiss="modal">Cancel</button>
                                <button type="submit" class="btn btn-success" id="product-save-button">Save Product</button>
                            </div>
                        </form>
                    </div>
                </div>
            </div>`;
        document.body.appendChild(modal.firstElementChild);
        modal = document.getElementById('product-modal');

        document.getElementById('product-image-url').addEventListener('input', event => {
            updateProductImagePreview(event.target.value);
        });
        document.getElementById('product-form').addEventListener('submit', saveProductFromModal);
    }

    document.getElementById('product-modal-title').textContent = editing ? 'Edit Product' : 'Add Product';
    document.getElementById('product-save-button').textContent = editing ? 'Update Product' : 'Add Product';
    document.getElementById('product-form').dataset.productId = editing ? String(product.id) : '';
    document.getElementById('product-name').value = editing ? product.name : '';
    document.getElementById('product-category').value = editing ? product.category : 'Satovi';
    document.getElementById('product-price').value = editing ? product.price : '';
    document.getElementById('product-stock').value = editing ? product.stock : '0';
    document.getElementById('product-image-url').value = editing ? (product.image_url || '') : '';
    updateProductImagePreview(editing ? (product.image_url || '') : '');

    bootstrap.Modal.getOrCreateInstance(modal).show();
}

function updateProductImagePreview(url) {
    const preview = document.getElementById('product-image-preview');
    if (!preview) return;
    const value = String(url || '').trim();
    if (!value) {
        preview.innerHTML = '<i class="fa-solid fa-image fs-2"></i>';
        preview.className = 'product-image-preview d-flex align-items-center justify-content-center text-muted';
        return;
    }
    preview.innerHTML = `<img src="${escapeHtml(value)}" alt="Product preview" onerror="this.style.display='none'; this.parentElement.innerHTML='<i class=\"fa-solid fa-image fs-2\"></i>'">`;
}

async function saveProductFromModal(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.checkValidity()) {
        form.reportValidity();
        return;
    }

    const productId = form.dataset.productId;
    const input = {
        name: document.getElementById('product-name').value.trim(),
        category: document.getElementById('product-category').value,
        price: Number(document.getElementById('product-price').value),
        stock: Number(document.getElementById('product-stock').value),
        image_url: document.getElementById('product-image-url').value.trim()
    };

    try {
        if (productId) await WatchlyApi.update('products', Number(productId), input);
        else await WatchlyApi.create('products', input);
        bootstrap.Modal.getInstance(document.getElementById('product-modal'))?.hide();
        await renderAdminDashboard();
    } catch (error) {
        showAdminStatus(error.message);
    }
}

async function updateOrderStatus(orderId, status) {
    try {
        await WatchlyApi.update('orders', orderId, { status });
        showAdminStatus(`Order #${orderId} changed to ${status}.`);
        await renderAdminEntity('orders');
    } catch (error) {
        showAdminStatus(error.message);
    }
}

async function deleteEntity(entity, id) {
    if (!confirm('Delete this record?')) return;
    try {
        await WatchlyApi.remove(entity, id);
        if (entity === 'products') await renderAdminDashboard();
        else await renderAdminEntity(entity);
    } catch (error) {
        showAdminStatus(error.message);
    }
}

function showAdminStatus(message) {
    const status = document.getElementById('admin-status');
    if (!status) return;
    status.className = 'alert alert-danger';
    status.textContent = message;
    status.classList.remove('d-none');
}
