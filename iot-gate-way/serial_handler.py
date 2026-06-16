import serial
import serial.tools.list_ports
import time
import config

class YoloSerial:
    def __init__(self, baud):
        self.baud = baud
        self.ser = None
        self.simulation_mode = False
        self.last_retry_at = 0
        self.retry_interval_sec = 3

        if not self._connect():
            self.simulation_mode = True
            print(f"[SERIAL] No YoloBit/USB Device found. Simulation Mode.")

    def get_port(self):
        ports = serial.tools.list_ports.comports()
        commPort = "None"

        preferred_port = str(getattr(config, 'COM_PORT', '') or '').strip()
        if preferred_port:
            for port in ports:
                if str(port.device) == preferred_port or str(port).startswith(preferred_port):
                    return preferred_port

        # Duyệt qua tất cả các cổng tìm thấy
        for port in ports:
            strPort = str(port)
            # Kiểm tra nhiều từ khóa nhận diện mạch nạp của YoloBit
            if "USB Serial" in strPort or "CP210" in strPort or "CH340" in strPort:
                splitPort = strPort.split(" ")
                commPort = splitPort[0]
                break # Dừng lại ngay khi tìm thấy mạch
        return commPort

    def _connect(self):
        port = self.get_port()
        if port == "None":
            return False

        try:
            self.ser = serial.Serial(port, self.baud, timeout=1)
            self.simulation_mode = False
            print(f"[SERIAL] Connected to {port}")
            return True
        except Exception as e:
            self.ser = None
            print(f"[SERIAL] Error connecting to {port}: {e}")
            return False

    def _disconnect(self, reason):
        if self.ser:
            try:
                self.ser.close()
            except Exception:
                pass
        self.ser = None
        self.simulation_mode = False
        print(f"[SERIAL] Disconnected: {reason}")

    def ensure_connected(self):
        if self.ser:
            return True

        now = time.time()
        if now - self.last_retry_at < self.retry_interval_sec:
            return False

        self.last_retry_at = now
        return self._connect()

    def read_full_data(self):
        self.ensure_connected()

        if self.ser:
            try:
                if self.ser.in_waiting <= 0:
                    return None

                line = self.ser.readline().decode('utf-8').strip()
                if not line or ':' not in line:
                    return None

                parts = line.split(',')
                data = {}
                for p in parts:
                    if ':' in p:
                        k, v = p.split(':', 1)
                        data[k.strip()] = float(v.strip())
                return data
            except (OSError, serial.SerialException) as e:
                self._disconnect(e)
                return None
            except Exception:
                return None
        return None

    def send_command(self, prefix, value):
        if not self.ensure_connected():
            return False

        if self.ser:
            try:
                cmd = f"!{prefix}:{value}#\n"
                self.ser.write(cmd.encode())
                return True
            except (OSError, serial.SerialException) as e:
                self._disconnect(e)
                return False

        return False
