"""
pico_w.py
================================================================================
MicroPython Firmware for Raspberry Pi Pico W (RP2040)
Project: SMART PATIENT EMERGENCY MONITORING AND HOSPITAL MANAGEMENT SYSTEM

Hardware:
  - Raspberry Pi Pico W (built-in CYW43439 Wi-Fi)
  - Emergency Push Button connected between GP14 and GND (uses internal PULL_UP)
  - Onboard LED ("LED") for Wi-Fi / Emergency status indication
  - Optional Modular Sensors (disabled by default; enable when attached)
  - NO GPS module

Educational Mini-Project Prototype:
  Sensor inputs are optional/modular and do not provide a medical diagnosis.
================================================================================
"""

import time
import network
import urequests
from machine import Pin

# ==============================================================================
# CONFIGURATION (Update before flashing onto Raspberry Pi Pico W)
# ==============================================================================
WIFI_SSID = "YOUR_WIFI_SSID"
WIFI_PASSWORD = "YOUR_WIFI_PASSWORD"

# Replace with your deployed Render HTTPS URL or local server IP
API_ENDPOINT = "https://your-service-name.onrender.com/api/device/readings"
# Set this to match your RP2040_API_KEY environment variable on the server
API_KEY = "REPLACE_WITH_YOUR_RP2040_API_KEY"

PATIENT_ID = "PT-1001"        # Configurable registered Patient ID
DEVICE_ID = "PICO-W-01"       # Unique ID for this Pico W unit
HEARTBEAT_INTERVAL_SEC = 15   # Regular heartbeat interval in seconds

# Modular sensor toggles (set True only if physical sensor modules are wired)
ENABLE_TEMPERATURE_SENSOR = False
ENABLE_HEART_RATE_SENSOR = False

# ==============================================================================
# HARDWARE PIN SETUP
# ==============================================================================
status_led = Pin("LED", Pin.OUT)
# Active-low emergency push button: GP14 -> Push Button -> GND
emergency_button = Pin(14, Pin.IN, Pin.PULL_UP)


# ==============================================================================
# WI-FI CONNECTION & RECONNECTION HANDLING
# ==============================================================================
def ensure_wifi_connected(wlan):
    """Connects to Wi-Fi or reconnects automatically if link drops."""
    if wlan.isconnected():
        return True

    print("[Wi-Fi] Connecting to SSID:", WIFI_SSID)
    wlan.active(True)
    wlan.connect(WIFI_SSID, WIFI_PASSWORD)

    for _ in range(20):
        if wlan.isconnected():
            ip = wlan.ifconfig()[0]
            print("[Wi-Fi] Connected! IP Address:", ip)
            status_led.on()
            return True
        status_led.toggle()
        time.sleep(0.5)

    status_led.off()
    print("[Wi-Fi] Connection failed. Will retry shortly.")
    return False


def get_wifi_rssi(wlan):
    """Safely reads Wi-Fi signal strength (RSSI in dBm) if supported."""
    try:
        return wlan.status("rssi")
    except Exception:
        return None


# ==============================================================================
# MODULAR OPTIONAL SENSOR FUNCTIONS
# ==============================================================================
def read_optional_temperature():
    """
    Modular temperature hook (e.g., DS18B20 on GP16 or thermistor on ADC0).
    Returns float (°C) when sensor hardware is enabled, otherwise None.
    """
    if not ENABLE_TEMPERATURE_SENSOR:
        return None
    # Example placeholder for real sensor driver integration:
    # ds_sensor.convert_temp(); time.sleep_ms(750); return round(ds_sensor.read_temp(rom), 1)
    return None


def read_optional_heart_rate():
    """
    Modular heart-rate hook (e.g., MAX30102 over I2C GP0/GP1).
    Returns integer BPM when sensor hardware is enabled, otherwise None.
    """
    if not ENABLE_HEART_RATE_SENSOR:
        return None
    # Example placeholder for real I2C pulse sensor driver integration:
    return None


def collect_modular_sensors():
    """Collects only the modular sensors currently enabled/attached."""
    sensors = {}
    temp = read_optional_temperature()
    hr = read_optional_heart_rate()

    if temp is not None:
        sensors["temperature"] = temp
    if hr is not None:
        sensors["heart_rate"] = hr
    return sensors


# ==============================================================================
# HTTP REST API CLIENT WITH FAILURE HANDLING
# ==============================================================================
def send_device_payload(wlan, message_type, button_pressed):
    """Builds JSON payload and posts it to the Node.js Express REST API."""
    if not ensure_wifi_connected(wlan):
        return False

    sensors = collect_modular_sensors()
    payload = {
        "patient_id": PATIENT_ID,
        "device_id": DEVICE_ID,
        "message_type": message_type,
        "wifi_status": "Connected",
        "emergency_button": bool(button_pressed),
        "emergency_status": "Emergency" if button_pressed else "Normal",
        "is_simulated": False
    }

    rssi = get_wifi_rssi(wlan)
    if rssi is not None:
        payload["wifi_rssi"] = rssi

    if sensors:
        payload["sensors"] = sensors

    headers = {
        "Content-Type": "application/json",
        "x-api-key": API_KEY
    }

    response = None
    try:
        response = urequests.post(API_ENDPOINT, json=payload, headers=headers, timeout=8)
        print("[API]", message_type, "-> HTTP", response.status_code, response.text)
        return 200 <= response.status_code < 300
    except Exception as exc:
        print("[API Error] Failed to send payload:", exc)
        return False
    finally:
        if response is not None:
            response.close()


# ==============================================================================
# MAIN MONITORING LOOP
# ==============================================================================
def main():
    wlan = network.WLAN(network.STA_IF)
    ensure_wifi_connected(wlan)

    last_heartbeat_ms = time.ticks_ms() - (HEARTBEAT_INTERVAL_SEC * 1000)
    prev_button_pressed = False

    print("[System] Pico W Patient Monitor started for Patient:", PATIENT_ID)

    while True:
        # Active-low check: value() == 0 means push button is pressed
        button_pressed = (emergency_button.value() == 0)

        # Immediate Emergency Push Button edge trigger with debounce
        if button_pressed and not prev_button_pressed:
            time.sleep_ms(50)  # Debounce
            if emergency_button.value() == 0:
                print("[ALERT] Emergency push button PRESSED!")
                for _ in range(4):
                    status_led.toggle()
                    time.sleep_ms(100)
                send_device_payload(wlan, "emergency", True)
                last_heartbeat_ms = time.ticks_ms()

        prev_button_pressed = button_pressed

        # Periodic heartbeat + optional modular sensor transmission
        elapsed_ms = time.ticks_diff(time.ticks_ms(), last_heartbeat_ms)
        if elapsed_ms >= HEARTBEAT_INTERVAL_SEC * 1000:
            has_sensors = bool(collect_modular_sensors())
            msg_type = "reading" if has_sensors else "heartbeat"
            send_device_payload(wlan, msg_type, False)
            last_heartbeat_ms = time.ticks_ms()

        time.sleep_ms(100)


if __name__ == "__main__":
    main()
