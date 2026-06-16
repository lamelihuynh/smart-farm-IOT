from Adafruit_IO import MQTTClient
import config
import requests

class AdafruitGateway:
    def __init__(self, on_message_callback, device_id=1, api_url='http://localhost:5001/api'):
        self.device_id = device_id
        self.api_url = api_url
        self.api_urls = [api_url]
        if 'localhost:5002' in api_url:
            self.api_urls.append(api_url.replace('5002', '5001'))
        elif 'localhost:5001' in api_url:
            self.api_urls.append(api_url.replace('5001', '5002'))
        self.client = MQTTClient(config.ADAFRUIT_IO_USERNAME, config.ADAFRUIT_IO_KEY)
        self.client.on_connect = self.connected
        self.client.on_message = on_message_callback
        self.sensor_feed_mapping = {}
        self.control_feeds = dict(config.CONTROL_FEEDS)
        self.channel_to_metric = {}
        self.client.connect()
        
        # Load cấu hình thiết bị từ backend
        self.load_device_config()

    def load_device_config(self):
        """Fetch sensor/control mapping từ backend"""
        for base_url in self.api_urls:
            try:
                response = requests.get(
                    f'{base_url}/device-config/devices/{self.device_id}/sensor-config',
                    timeout=10
                )
                if response.status_code == 200:
                    data = response.json()
                    channels = data.get('channels', [])
                    self.sensor_feed_mapping = {}
                    self.channel_to_metric = {}

                    for item in channels:
                        channel_number = item.get('channel_number')
                        feed_key = item.get('adafruit_feed_key')
                        metric_key = item.get('metric_key')
                        if channel_number is None:
                            continue
                        channel_key = f'V{channel_number}'
                        self.channel_to_metric[channel_key] = metric_key
                        if feed_key:
                            self.sensor_feed_mapping[channel_key] = feed_key

                    self.api_url = base_url
                    print(f"[ADAFRUIT] Loaded sensor mapping from {base_url}: {self.sensor_feed_mapping}")
                    return True
                print(f"[ADAFRUIT] Mapping load failed from {base_url}, status={response.status_code}, body={response.text}")
            except Exception as e:
                print(f"[ERROR] Failed to load feed mapping from {base_url}: {e}")
        return False  # Fallback to config

    def connected(self, client):
        print("[ADAFRUIT] Connected successfully!")

        # Subscribe to control feeds
        for feed_key in self.control_feeds.values():
            if feed_key:
                self.client.subscribe(feed_key)

        self.client.publish(self.control_feeds['lcd'], "Gateway: Online")

    def publish_sensor_data(self, data):
        """
        Publish sensor data theo channel mapping
        
        Args:
            data: dict { 'V1': 25.5, 'V2': 65, 'V3': 8500 }
        """
        fallback_mapping = {
            f'V{i}': f'sensor{i}'
            for i in range(1, 21)
        }
        fallback_mapping.update({
            'V1': config.FEEDS_SENSOR['T'],
            'V2': config.FEEDS_SENSOR['H'],
            'V3': config.FEEDS_SENSOR['S'],
            'V4': config.FEEDS_SENSOR['L'],
        })

        for channel, value in data.items():
            feed_key = self.sensor_feed_mapping.get(channel) or fallback_mapping.get(channel)
            if feed_key:
                self.client.publish(feed_key, value)
                print(f"[ADAFRUIT] Published {channel}={value} to feed '{feed_key}'")
            else:
                print(f"[WARNING] No feed mapping for channel {channel}")
        
        # Also send to backend API for database storage
        for base_url in self.api_urls:
            try:
                response = requests.post(
                    f'{base_url}/sensor-data/devices/{self.device_id}/record',
                    json={'data': data},
                    timeout=10
                )
                if response.ok:
                    print(f"[BACKEND] sensor-data sync status={response.status_code} via {base_url} body={response.text}")
                    break
                print(f"[BACKEND] sensor-data sync status={response.status_code} via {base_url} body={response.text}")
            except Exception as e:
                print(f"[ERROR] Failed to save data to DB via {base_url}: {e}")

    def loop(self):
        self.client.loop()
