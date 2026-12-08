const nodemailer = require("nodemailer");

let cachedTransporter = null;
let cachedConfigKey = "";

function obtenerTransporter() {
    const user = String(process.env.SMTP_USER || "").trim();
    const pass = String(process.env.SMTP_PASS || "").trim();
    if (!user || !pass) return null;

    const host = String(process.env.SMTP_HOST || "smtp.gmail.com").trim();
    const port = Number(process.env.SMTP_PORT || 587);
    const configKey = `${host}:${port}:${user}`;

    if (!cachedTransporter || cachedConfigKey !== configKey) {
        cachedTransporter = nodemailer.createTransport({
            host,
            port,
            secure: port === 465,
            auth: { user, pass },
            connectionTimeout: 10000,
            greetingTimeout: 10000,
            socketTimeout: 15000
        });
        cachedConfigKey = configKey;
    }

    return { transporter: cachedTransporter, user };
}

async function enviarCorreoCodigo(destinatario, codigo) {
    const config = obtenerTransporter();
    if (!config) {
        return { enviado: false };
    }

    const correoDestino = String(destinatario || "").trim().toLowerCase();
    const codigoLimpio = String(codigo || "").trim();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(correoDestino) || !/^\d{6}$/.test(codigoLimpio)) {
        return { enviado: false };
    }

    try {
        await config.transporter.sendMail({
            from: `"SEROF" <${config.user}>`,
            to: correoDestino,
            subject: "Código de verificación - SEROF",
            text: `Tu código de verificación de un solo uso para SEROF es: ${codigoLimpio}. Este código expira en 10 minutos.`,
            html:
                `<p>Tu código de verificación de un solo uso para <strong>SEROF</strong> es:</p>` +
                `<h2 style="letter-spacing:4px;color:#0f766e;">${codigoLimpio}</h2>` +
                `<p>Este código expira en 10 minutos.</p>`
        });

        return { enviado: true };
    } catch (err) {
        console.error("Error enviando correo SMTP:", err.message);
        return { enviado: false };
    }
}

module.exports = { enviarCorreoCodigo };