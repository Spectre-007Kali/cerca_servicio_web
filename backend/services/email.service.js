const nodemailer = require("nodemailer");

async function enviarCorreoCodigo(destinatario, codigo) {
    const user = String(process.env.SMTP_USER || "").trim();
    const pass = String(process.env.SMTP_PASS || "").trim();

    if (!user || !pass) {
        return { enviado: false };
    }

    try {
        const transporter = nodemailer.createTransport({
            host: process.env.SMTP_HOST || "smtp.gmail.com",
            port: Number(process.env.SMTP_PORT || 587),
            secure: Number(process.env.SMTP_PORT || 587) === 465,
            auth: { user, pass }
        });

        await transporter.sendMail({
            from: '"SEROF" <' + user + '>',
            to: destinatario,
            subject: "Código de verificación - SEROF",
            html: '<p>Tu código de verificación de un solo uso para <strong>SEROF</strong> es:</p>' +
                  '<h2 style="letter-spacing:4px;color:#0f766e;">' + codigo + '</h2>' +
                  '<p>Este código expira en 10 minutos.</p>'
        });

        return { enviado: true };
    } catch (err) {
        console.error("Error enviando correo SMTP:", err.message);
        return { enviado: false };
    }
}

module.exports = { enviarCorreoCodigo };