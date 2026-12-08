const assert = require("node:assert");
const {
    cifrarTexto,
    descifrarTexto,
    limpiarTelefono10,
    esTelefonoValido10,
    esPasswordSegura,
    calcularDistanciaKm
} = require("./utils/seguridad");

console.log("=== AUDITORÍA DE SEGURIDAD SEROF ===");

// 1. Cifrado AES-256-GCM e integridad
const original = "Av. Gregorio Méndez 1204, Villahermosa, Tabasco";
const cifrado1 = cifrarTexto(original);
const cifrado2 = cifrarTexto(original);
const descifrado = descifrarTexto(cifrado1);

assert.strictEqual(cifrado1.startsWith("enc:"), true, "El texto no se cifró con AES-256-GCM.");
assert.notStrictEqual(cifrado1, cifrado2, "El IV aleatorio debe generar cifrados distintos.");
assert.strictEqual(descifrado, original, "El descifrado no coincide con el original.");
assert.strictEqual(descifrarTexto(`${cifrado1}ff`), "", "Debe rechazar textos cifrados manipulados.");

// 2. Validación y normalización de teléfono WhatsApp (10 dígitos)
assert.strictEqual(esTelefonoValido10("9931234567"), true, "Teléfono válido rechazado.");
assert.strictEqual(esTelefonoValido10("+52 993 123 4567"), true, "Teléfono con prefijo +52 rechazado.");
assert.strictEqual(limpiarTelefono10("+5219931234567"), "9931234567", "No normalizó prefijo +521.");
assert.strictEqual(esTelefonoValido10("12345"), false, "Teléfono corto aceptado.");

// 3. Política de contraseñas robustas
assert.strictEqual(esPasswordSegura("Serof2026"), true, "Contraseña segura rechazada.");
assert.strictEqual(esPasswordSegura("12345"), false, "Contraseña débil aceptada.");
assert.strictEqual(esPasswordSegura("sololetras"), false, "Contraseña sin números aceptada.");

// 4. Cálculo de distancia geográfica
const distanciaMismoPunto = calcularDistanciaKm(17.9892, -92.9475, 17.9892, -92.9475);
assert.strictEqual(distanciaMismoPunto, 0, "La distancia entre coordenadas iguales debe ser 0.");

console.log("✔ Cifrado AES-256-GCM e integridad verificados.");
console.log("✔ Validación y limpieza de teléfono WhatsApp (10 dígitos) verificadas.");
console.log("✔ Política de contraseñas robustas verificada.");
console.log("✔ Cálculo de distancia geográfica verificado.");
console.log("=== TODAS LAS PRUEBAS SUPERADAS ===");