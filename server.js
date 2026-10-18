require('dotenv').config();
const express = require('express');
const cors = require('cors');
const axios = require('axios');
const path = require('path');

const app = express();

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// EJS Configuration
app.set('views', path.join(__dirname, 'views'));
app.set('view engine', 'ejs');

// Storage In-Memory (Catatan: Bersifat sementara di Vercel serverless)
const pendingOrders = {};
const ordersHistory = [];  // Menyimpan riwayat semua transaksi
const accountsHistory = []; // Menyimpan riwayat akun yang berhasil dibuat

const packages = {
    1: { name: 'Member 1 Bulan', price: 25000, day: 30, role: 'member' },
    2: { name: 'Member Permanen', price: 40000, day: 999, role: 'member' },
    3: { name: 'Reseller Permanen', price: 55000, day: 999, role: 'reseller' },
    4: { name: 'Partner Permanen', price: 80000, day: 999, role: 'partner' }
};

// Render Homepage
app.get('/', (req, res) => {
    res.render('index');
});

// Create Order via Atlas API
app.post('/api/order', async (req, res) => {
    try {
        const { username, password, packageId } = req.body;
        
        if (!username || !password || !packageId || !packages[packageId]) {
            return res.status(400).json({ error: 'Invalid input or package' });
        }

        const pkg = packages[packageId];
        const amount = pkg.price;
        const ref = 'INV-' + Date.now();

        // Request ke Payment Gateway Atlas
        const response = await axios.get('https://qris.atlas-by-erlan.com/topup', {
            params: {
                nominal: amount,
                apikey: process.env.ATLAS_API_KEY,
                reference: ref
            }
        });

        if (response.data && response.data.ok && response.data.data) {
            const data = response.data.data;
            const qrisImageUrl = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(data.qris)}`;

            const newOrder = {
                id: data.id,
                username,
                password,
                packageId,
                packageName: pkg.name,
                day: pkg.day,
                role: pkg.role,
                status: 'pending',
                amount: data.base_amount,
                total: data.pay_amount,
                qris_string: data.qris,
                qris_image: qrisImageUrl,
                payment_link: data.checkout_url,
                created_at: new Date().toLocaleString('id-ID')
            };

            pendingOrders[data.id] = newOrder;

            res.json({
                success: true,
                invoice_id: data.id,
                total: data.pay_amount,
                qris_image: qrisImageUrl,
                payment_link: data.checkout_url,
                package: pkg
            });
        } else {
            console.error("Atlas Error:", response.data);
            res.status(500).json({ error: 'Gagal membuat invoice pembayaran.' });
        }
    } catch (error) {
        console.error('Order Error:', error.response?.data || error.message);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Check Status Order via Atlas API
app.get('/api/status/:invoice_id', async (req, res) => {
    try {
        const { invoice_id } = req.params;
        const order = pendingOrders[invoice_id];

        if (!order) {
            return res.status(404).json({ error: 'Invoice tidak ditemukan' });
        }

        const response = await axios.get('https://qris.atlas-by-erlan.com/check-status', {
            params: { id: invoice_id }
        });

        if (response.data && response.data.ok && response.data.data) {
            const status = response.data.data.status;
            
            if (status === 'paid' && order.status !== 'paid') {
                order.status = 'paid';

                try {
                    // Create account ke server Lanxyz
                    const lanxyzRes = await axios.get(`https://app.atlas-by-erlan.com/accountadd`, {
                        params: {
                            pw: process.env.ADMIN_PW,
                            username: order.username,
                            password: order.password,
                            role: order.role || 'member',
                            day: order.day
                        }
                    });
                    
                    if (lanxyzRes.data && lanxyzRes.data.created) {
                        order.account = lanxyzRes.data.user;

                        // SIMPAN RIWAYAT
                        ordersHistory.push(order);
                        accountsHistory.push({
                            username: order.username,
                            password: order.password,
                            role: order.role,
                            day: order.day,
                            package: packages[order.packageId].name,
                            created_at: new Date().toLocaleString('id-ID')
                        });

                        return res.json({ 
                            success: true, 
                            status: 'paid', 
                            account: lanxyzRes.data.user,
                            package: packages[order.packageId]
                        });
                    } else {
                        console.error("Account creation failed:", lanxyzRes.data);
                        return res.status(500).json({ error: 'Pembayaran berhasil, namun gagal membuat akun.' });
                    }
                } catch (lanxyzErr) {
                    console.error("Account creation Error:", lanxyzErr.message);
                    return res.status(500).json({ error: 'Pembayaran berhasil, namun terjadi kesalahan pada server akun.' });
                }
            }

            if (order.status === 'paid' && order.account) {
                 return res.json({ 
                    success: true, 
                    status: 'paid', 
                    account: order.account,
                    package: packages[order.packageId]
                });
            }

            res.json({
                success: true,
                status: status
            });
        } else {
            res.status(500).json({ error: 'Gagal mengambil status dari payment gateway.' });
        }
    } catch (error) {
        console.error('Status Check Error:', error.response?.data || error.message);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Jalankan server secara lokal (Tidak dieksekusi di Vercel)
if (process.env.NODE_ENV !== 'production') {
    const PORT = process.env.PORT || 3000;
    app.listen(PORT, () => {
        console.log(`Server is running on http://localhost:${PORT}`);
    });
}

// Wajib diexport untuk Vercel Serverless
module.exports = app;
