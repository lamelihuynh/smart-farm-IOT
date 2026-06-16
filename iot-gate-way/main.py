import time
import os
import config
from adafruit_handler import AdafruitGateway
from serial_handler import YoloSerial

current_pump = 0
current_relay = 0
last_publish = 0
demo_counter = 0

def normalize_hex_color(payload):
    if payload is None:
        return None

    value = str(payload).strip()
    if not value.startswith("#") or len(value) != 7:
        return None

    try:
        r = int(value[1:3], 16)
        g = int(value[3:5], 16)
        b = int(value[5:7], 16)
        return f"{r},{g},{b}"
    except Exception:
        return None

def normalize_binary_payload(payload):
    if payload is None:
        return None

    normalized = str(payload).strip().lower()
    if normalized in ("1", "on", "true", "high"):
        return 1
    if normalized in ("0", "off", "false", "low"):
        return 0

    try:
        return 1 if int(float(normalized)) != 0 else 0
    except Exception:
        return None

def handle_message(client, feed_id, payload):
    global current_pump, current_relay
    print(f"[CLOUD] Command: {feed_id} → {payload}")

    if feed_id == config.CONTROL_FEEDS['pump']:
        next_state = normalize_binary_payload(payload)
        if next_state is None:
            print(f"[CLOUD] Ignore invalid pump payload: {payload}")
            return

        current_pump = next_state
        yolo.send_command("PUMP", current_pump)
        print(f"[CLOUD] Pump state updated to {current_pump}")
    elif feed_id == config.CONTROL_FEEDS['relay']:
        next_state = normalize_binary_payload(payload)
        if next_state is None:
            print(f"[CLOUD] Ignore invalid relay payload: {payload}")
            return

        current_relay = next_state
        yolo.send_command("RELAY", current_relay)
        print(f"[CLOUD] Relay state updated to {current_relay}")
    elif feed_id == config.CONTROL_FEEDS['rgb']:
        rgb_csv = normalize_hex_color(payload)
        if rgb_csv is None:
            print(f"[CLOUD] Ignore invalid RGB payload: {payload}")
            return

        yolo.send_command("RGB", rgb_csv)
        print(f"[CLOUD] Forward RGB command to serial: {rgb_csv}")
    elif feed_id == config.CONTROL_FEEDS['lcd']:
        text = str(payload).replace("\n", " ").strip()
        if not text:
            print("[CLOUD] Ignore empty LCD payload")
            return

        yolo.send_command("LCD", text)
        print(f"[CLOUD] Forward LCD command to serial: {text}")

# Device ID và API URL lấy từ biến môi trường để tránh hardcode
DEVICE_ID = int(os.getenv('DEVICE_ID', '1'))
API_URL = os.getenv('API_URL', 'http://localhost:5001/api')

yolo = YoloSerial(config.BAUD_RATE) 
ada = AdafruitGateway(handle_message, device_id=DEVICE_ID, api_url=API_URL)

def make_demo_data():
    global demo_counter
    demo_counter += 1
    # Dữ liệu giả lập theo đúng format serial: T/H/S/L
    return {
        'T': 50 + (demo_counter % 5),
        'H': 60 + (demo_counter % 10),
        'S': 35 + (demo_counter % 20),
        'L': 100 + (demo_counter % 80),
    }

while True:
    ada.loop()
    data = yolo.read_full_data()
    if data is None and yolo.simulation_mode:
        data = make_demo_data()
    
    if data:
        print(f"[GATEWAY] Raw sensor data: {data}")
        # Map serial data → channels
        # Giả sử: T→V1, H→V2, S→V3, L→V4
        channel_data = {
            'V1': data.get('T'),
            'V2': data.get('H'),
            'V3': data.get('S'),
            'V4': data.get('L')
        }
        print(f"[GATEWAY] Channel payload: {channel_data}")

        if time.time() - last_publish > 20: 
            # Publish sensor data theo channel mapping
            ada.publish_sensor_data(channel_data)
            last_publish = time.time()

    # Loop nhanh để nhận lệnh MQTT gần realtime, còn publish sensor vẫn bị chặn bởi last_publish.
    time.sleep(1)
