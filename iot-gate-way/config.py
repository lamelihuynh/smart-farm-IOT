# Thông tin tài khoản Adafruit IO
ADAFRUIT_IO_USERNAME = "xamnhach"
ADAFRUIT_IO_KEY = "aio_SCLh184D5GtewULWBNybL3p95iEC"

# Cấu hình phần cứng
COM_PORT = "cu.usbserial-1120" 
BAUD_RATE = 115200

# Ngưỡng logic tự động
SOIL_THRESHOLD = 50 
TEMP_THRESHOLD = 35
MANUAL_OVERRIDE_SECONDS = 180
DISPLAY_OVERRIDE_SECONDS = 180

# Feed mặc định, dùng làm fallback nếu backend chưa trả cấu hình.
FEEDS_SENSOR = {
    'T': 'sensor1',  # Temperature
    'H': 'sensor2',  # Humidity
    'S': 'sensor3',  # Soil Moisture
    'L': 'sensor4',  # Light
}

CONTROL_FEEDS = {
    'pump': 'button1',
    'relay': 'button2',
    'lcd': 'lcd-display',
    'rgb': 'color-rgb',
}
