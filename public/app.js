// DOM Elements
const orderModal = document.getElementById('orderModal');
const modalFormState = document.getElementById('modalFormState');
const modalPaymentState = document.getElementById('modalPaymentState');
const modalSuccessState = document.getElementById('modalSuccessState');
const planPackageId = document.getElementById('planPackageId');
const selectedPlanName = document.getElementById('selectedPlanName');
const selectedPlanPrice = document.getElementById('selectedPlanPrice');
const errorMsg = document.getElementById('errorMsg');
const errorText = document.getElementById('errorText');
const submitBtn = document.getElementById('submitBtn');
const qrisImg = document.getElementById('qrisImg');
const qrisTotal = document.getElementById('qrisTotal');
const qrisLoader = document.getElementById('qrisLoader');
const paymentLink = document.getElementById('paymentLink');

let pollingInterval = null;
let currentInvoiceId = null;

// Map packageId to package info
const packageMap = {
    1: { name: 'Member 1 Bulan', price: '25.000', day: 30, role: 'member' },
    2: { name: 'Member Permanen', price: '40.000', day: 999, role: 'member' },
    3: { name: 'Reseller Permanen', price: '55.000', day: 999, role: 'reseller' },
    4: { name: 'Partner Permanen', price: '80.000', day: 999, role: 'partner' }
};

console.log('✅ App.js loaded!');
console.log('📦 Package Map:', packageMap);

function openModal(packageId, name, priceStr) {
    console.log('🔓 Open Modal:', { packageId, name, priceStr });
    
    planPackageId.value = packageId;
    selectedPlanName.textContent = name;
    selectedPlanPrice.textContent = priceStr;
    
    // Reset form
    const form = document.getElementById('orderForm');
    if (form) form.reset();
    errorMsg.classList.add('hidden');
    
    // Show modal
    orderModal.classList.remove('hidden');
    orderModal.style.display = 'flex';
    
    // Show form state
    modalFormState.classList.remove('hidden');
    modalFormState.style.display = 'block';
    modalPaymentState.classList.add('hidden');
    modalPaymentState.style.display = 'none';
    modalSuccessState.classList.add('hidden');
    modalSuccessState.style.display = 'none';
}

function closeModal() {
    console.log('❌ Close Modal');
    orderModal.classList.add('hidden');
    orderModal.style.display = 'none';
    if (pollingInterval) {
        clearInterval(pollingInterval);
        pollingInterval = null;
    }
}

function closeModalAndReload() {
    closeModal();
    window.location.reload();
}

function cancelPayment() {
    console.log('❌ Cancel Payment');
    if (pollingInterval) {
        clearInterval(pollingInterval);
        pollingInterval = null;
    }
    closeModal();
}

async function submitOrder(e) {
    e.preventDefault();
    console.log('📤 Submit Order called');
    
    const username = document.getElementById('username').value.trim();
    const password = document.getElementById('password').value.trim();
    const packageId = planPackageId.value;
    
    console.log('📝 Form data:', { username, password, packageId });
    
    if (!username || !password) {
        showError("Mohon isi semua bidang.");
        return;
    }

    if (!packageId || !packageMap[packageId]) {
        showError("Paket tidak valid. Silakan pilih ulang.");
        return;
    }

    // Set Loading State
    submitBtn.innerHTML = '<div class="loader !w-5 !h-5 border-white border-l-transparent"></div> <span>Membuat Pesanan...</span>';
    submitBtn.disabled = true;
    errorMsg.classList.add('hidden');

    try {
        const payload = { username, password, packageId };
        console.log('🚀 Sending payload:', payload);
        
        const response = await fetch('/api/order', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(payload)
        });

        const data = await response.json();
        console.log('📥 Response:', data);

        if (response.ok && data.success) {
            // Show QRIS state
            modalFormState.classList.add('hidden');
            modalFormState.style.display = 'none';
            modalPaymentState.classList.remove('hidden');
            modalPaymentState.style.display = 'flex';
            
            qrisTotal.textContent = `Rp ${data.total.toLocaleString('id-ID')}`;
            qrisLoader.classList.remove('hidden');
            
            qrisImg.onload = function() {
                console.log('✅ QRIS image loaded');
                qrisLoader.classList.add('hidden');
            };
            qrisImg.onerror = function() {
                console.log('❌ QRIS image failed to load');
                qrisLoader.classList.add('hidden');
            };
            qrisImg.src = data.qris_image;
            paymentLink.href = data.payment_link;
            
            currentInvoiceId = data.invoice_id;
            console.log('📋 Invoice ID:', currentInvoiceId);
            
            // Start polling status
            startPolling(currentInvoiceId);
        } else {
            console.log('❌ Order failed:', data);
            showError(data.error || "Gagal membuat pesanan. Silakan coba lagi.");
        }
    } catch (err) {
        console.error('❌ Submit order error:', err);
        showError("Kesalahan koneksi. Silakan coba lagi.");
    } finally {
        // Reset button state
        submitBtn.innerHTML = '<span>Lanjutkan ke Pembayaran</span><i class="ph-bold ph-arrow-right group-hover:translate-x-1 transition-transform"></i>';
        submitBtn.disabled = false;
    }
}

function showError(msg) {
    console.log('⚠️ Error:', msg);
    if (errorText) errorText.textContent = msg;
    errorMsg.classList.remove('hidden');
}

function startPolling(invoiceId) {
    if (pollingInterval) {
        clearInterval(pollingInterval);
        pollingInterval = null;
    }
    
    console.log('🔄 Start polling for invoice:', invoiceId);
    
    pollingInterval = setInterval(async () => {
        try {
            const res = await fetch(`/api/status/${invoiceId}`);
            const data = await res.json();
            console.log('📊 Polling response:', data);
            
            if (data.success && data.status === 'paid' && data.account) {
                // Stop polling
                clearInterval(pollingInterval);
                pollingInterval = null;
                
                console.log('✅ Payment confirmed!');
                
                // Show success state
                modalPaymentState.classList.add('hidden');
                modalPaymentState.style.display = 'none';
                modalSuccessState.classList.remove('hidden');
                modalSuccessState.style.display = 'flex';
                
                document.getElementById('resUser').textContent = data.account.username;
                document.getElementById('resPass').textContent = data.account.password;
                document.getElementById('resExpired').textContent = data.account.expiredDate;
            }
            
            if (data.status === 'expired') {
                clearInterval(pollingInterval);
                pollingInterval = null;
                showError('QRIS telah expired. Silakan pesan ulang.');
                setTimeout(() => {
                    closeModal();
                }, 3000);
            }
        } catch (err) {
            console.error("❌ Polling error:", err);
        }
    }, 4000);
}

// Close modal when clicking outside
orderModal.addEventListener('click', (e) => {
    if (e.target === orderModal) {
        closeModal();
    }
});

// Debug - cek apakah fungsi tersedia di global
window.openModal = openModal;
window.closeModal = closeModal;
window.submitOrder = submitOrder;

console.log('✅ All functions registered!');
console.log('📌 Available: openModal(), closeModal(), submitOrder()');
