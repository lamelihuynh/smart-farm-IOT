from wifi import __wifi__
from machine import RTC
import ntptime
import time
from yolobit import *
button_a.on_pressed = None
button_b.on_pressed = None
button_a.on_pressed_ab = button_b.on_pressed_ab = -1
from event_manager import *
from machine import Pin, SoftI2C
from aiot_dht20 import DHT20
from aiot_lcd1602 import LCD1602
import sys
import uselect
from aiot_rgbled import RGBLed

count_lcd = 0
manual_lcd_until_ms = 0
manual_lcd_text = ''

event_manager.reset()
aiot_dht20 = DHT20()
aiot_lcd1602 = LCD1602()
tiny_rgb = RGBLed(pin0.pin, 4)

pin13.write_digital(0)
pin14.write_digital(0)

def read_terminal_input():
    spoll = uselect.poll()
    spoll.register(sys.stdin, uselect.POLLIN)
    input_str = ''
    if spoll.poll(0):
        input_str = sys.stdin.read(1)
        while spoll.poll(0):
            input_str = input_str + sys.stdin.read(1)
    spoll.unregister(sys.stdin)
    return input_str

def update_led_color(r, g, b):
    for i in range(4):
        tiny_rgb.show(i, (r, g, b))

def pad_lcd_line(text, width=16):
    text = str(text)
    if len(text) >= width:
        return text[:width]
    return text + (' ' * (width - len(text)))

def show_lcd_message(text):
    global manual_lcd_text, manual_lcd_until_ms
    manual_lcd_text = text[:32]
    manual_lcd_until_ms = time.ticks_add(time.ticks_ms(), 180000)
    aiot_lcd1602.clear()
    aiot_lcd1602.move_to(0, 0)
    aiot_lcd1602.putstr(pad_lcd_line(manual_lcd_text[:16]))
    aiot_lcd1602.move_to(0, 1)
    aiot_lcd1602.putstr(pad_lcd_line(manual_lcd_text[16:32]))

def is_manual_lcd_active():
    return time.ticks_diff(manual_lcd_until_ms, time.ticks_ms()) > 0

def extract_command_content(raw_input, prefix):
    start_index = raw_input.find(prefix)
    if start_index < 0:
        return None

    start_index += len(prefix)
    end_index = raw_input.find('#', start_index)
    if end_index < 0:
        return None

    return raw_input[start_index:end_index]

aiot_lcd1602.backlight_on()
aiot_lcd1602.clear()
display.scroll('Ready')

while True:
    aiot_dht20.read_dht20()
    temp = aiot_dht20.dht20_temperature()
    humi = aiot_dht20.dht20_humidity()
    soil = round(translate((pin1.read_analog()), 0, 4095, 0, 100))
    light = round(translate((pin2.read_analog()), 0, 4095, 0, 100))

    raw_input = read_terminal_input()
    if len(raw_input) > 0:
        if "!PUMP:1#" in raw_input:
            pin13.write_digital(1)
        elif "!PUMP:0#" in raw_input:
            pin13.write_digital(0)
        elif "!RELAY:1#" in raw_input:
            pin14.write_digital(1)
        elif "!RELAY:0#" in raw_input:
            pin14.write_digital(0)
        elif "!RGB:" in raw_input and "#" in raw_input:
            try:
                content = extract_command_content(raw_input, "!RGB:")
                if content is None:
                    raise ValueError("Invalid RGB command")
                r, g, b = map(int, content.split(","))
                update_led_color(r, g, b)
            except:
                pass
        elif "!LCD:" in raw_input and "#" in raw_input:
            try:
                content = extract_command_content(raw_input, "!LCD:")
                if content is None:
                    raise ValueError("Invalid LCD command")
                show_lcd_message(content)
            except:
                pass

    relay_status = pin14.read_digital()
    pump_status = pin13.read_digital()
    msg = f'T:{temp},H:{humi},S:{soil},L:{light},R:{relay_status},P:{pump_status}'
    print(msg)

    count_lcd += 1
    if count_lcd >= 3:
        if not is_manual_lcd_active():
            aiot_lcd1602.move_to(0, 0)
            aiot_lcd1602.putstr(pad_lcd_line('T:' + str(temp) + ' H:' + str(humi)))
            aiot_lcd1602.move_to(0, 1)
            aiot_lcd1602.putstr(pad_lcd_line('S:' + str(soil) + ' L:' + str(light)))
        count_lcd = 0

    time.sleep_ms(500)
