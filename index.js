require('dotenv').config();
const mqtt = require('mqtt');
const fs = require('fs');
const { createClient } = require('@supabase/supabase-js');

// ==========================================
// 1. CONFIGURACIÓN DEL ENTORNO
// ==========================================
// 🔴 CAMBIA ESTO A true PARA CONECTAR AL BROKER MOSQUITTO REAL
const IS_PRODUCTION = false; 

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_KEY;
const supabase = createClient(supabaseUrl, supabaseKey);

// ==========================================
// 2. FUNCIONES DE BASE DE DATOS (Reutilizables)
// ==========================================
async function guardarAcceso(uid, status, timestampISO) {
    const { error } = await supabase
        .from('access_logs')
        .insert([{
            uid: uid,
            status: status, // 'card_auth' o 'operator_left'
            device_timestamp: timestampISO
        }]);

    if (error) {
        console.error('❌ Error guardando acceso:', error.message);
    } else {
        console.log(`💾 [DB] Acceso registrado: ${status} (UID: ${uid})`);
    }
}

async function guardarAlerta(alertType, timestampISO) {
    const { error } = await supabase
        .from('security_alerts')
        .insert([{
            alert_type: alertType,
            device_timestamp: timestampISO,
            resolved: false
        }]);

    if (error) {
        console.error('❌ Error guardando alerta:', error.message);
    } else {
        console.log(`🚨 [DB] Alerta crítica registrada: ${alertType}`);
    }
}

// ==========================================
// 3. MODO PRODUCCIÓN (Mosquitto + ESP32)
// ==========================================
if (IS_PRODUCTION) {
    console.log('🚀 Iniciando en MODO PRODUCCIÓN (Conectando a Mosquitto mTLS)...');
    
    const mqttOptions = {
        host: '10.55.134.84',
        port: 8883,
        protocol: 'mqtts',
        ca: fs.readFileSync('./certs/ca.crt'),
        cert: fs.readFileSync('./certs/client.crt'),
        key: fs.readFileSync('./certs/client.key'),
        rejectUnauthorized: true
    };

    const client = mqtt.connect(mqttOptions);

    client.on('connect', () => {
        console.log('✅ Conectado a Mosquitto. Escuchando eventos del ESP32...');
        client.subscribe('forklift/#');
    });

    client.on('message', async (topic, message) => {
        try {
            const payload = JSON.parse(message.toString());
            const eventDate = new Date(payload.timestamp * 1000).toISOString();

            if (topic === 'forklift/card' || topic === 'forklift/operator_left') {
                await guardarAcceso(payload.uid, payload.event, eventDate);
            } else if (topic === 'forklift/unauthorized_ignition') {
                await guardarAlerta(payload.event, eventDate);
            }
        } catch (error) {
            console.error('❌ Error procesando mensaje MQTT:', error.message);
        }
    });

    client.on('error', (error) => console.error('❌ Error MQTT:', error));

} 
// ==========================================
// 4. MODO DEMOSTRACIÓN (Generador de datos)
// ==========================================
else {
    console.log('🧪 Iniciando en MODO DEMO. Generando datos simulados...');
    
    const mockUIDs = ["AA11BB22", "CC33DD44", "FF99EE88"];

    // Ejecutar cada 3 segundos (3000 ms)
    setInterval(async () => {
        const now = new Date().toISOString();
        const rand = Math.random();
        
        // Seleccionar un UID al azar de la lista
        const randomUID = mockUIDs[Math.floor(Math.random() * mockUIDs.length)];

        // Simular diferentes escenarios probabilísticos
        if (rand < 0.45) {
            // 45% de probabilidad: Alguien escanea su tarjeta
            await guardarAcceso(randomUID, 'card_auth', now);
        } else if (rand < 0.90) {
            // 45% de probabilidad: El operador se retira
            await guardarAcceso(randomUID, 'operator_left', now);
        } else {
            // 10% de probabilidad: Intento de encendido no autorizado (Alerta)
            await guardarAlerta('unauthorized_ignition', now);
        }
        
    }, 3000); // <-- Puedes cambiar este número para que sea más rápido o más lento
}