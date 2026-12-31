#pragma once

#include <Arduino.h>
#include <ArduinoJson.h>
#include <ConfigurableFirmata.h>
#include <ESP32Servo.h>
#include <FirmataExt.h>
#include <RoverPeripheral.h>

#include <vector>

/*
 * RoverPeripheralFirmata is the protocol-facing implementation behind the
 * small RoverPeripheral public facade. Keeping this class private prevents
 * peripheral sketches from depending on Firmata types while ordinary Firmata
 * tooling can still use digital, PWM, and servo commands on the same stream.
 */
class RoverPeripheralFirmata : public FirmataFeature {
 public:
  explicit RoverPeripheralFirmata(const String& name);

  void setName(const String& name);

  void addServoSlider(const SliderControlConfig& config, const ServoOutput& output);
  void addPwmSlider(const SliderControlConfig& config, const PwmOutput& output);
  void addDigitalButton(const ButtonControlConfig& config, const DigitalOutput& output);
  void addSlider(const SliderControlConfig& config, SliderCallback callback);
  void addButton(const ButtonControlConfig& config, ButtonCallback callback);
  void addNumber(const NumberControlConfig& config, NumberCallback callback);
  void addText(const TextControlConfig& config, TextCallback callback);

  void addRoverCameraServo(const RoverCameraServoConfig& config);
  void addRoverHeadlight(const RoverDigitalOutputConfig& config);
  void addRoverLaser(const RoverDigitalOutputConfig& config);

  void begin(FirmataExt& extension);

  // FirmataFeature methods let FirmataExt route standard and custom SysEx
  // operations through the same parser that owns the serial connection.
  void handleCapability(byte pin) override;
  boolean handlePinMode(byte pin, int mode) override;
  boolean handleSysex(byte command, byte argc, byte* argv) override;
  void reset() override;

 private:
  enum class ControlType {
    Slider,
    Button,
    Number,
    Text,
  };

  enum class OutputType {
    Servo,
    Pwm,
    Digital,
    Custom,
  };

  struct ControlRegistration {
    String id;
    String name;
    ControlType type;
    OutputType output;
    int minimum = 0;
    int maximum = 0;
    size_t maximumLength = 0;
    ButtonMode buttonMode = ButtonMode::Momentary;
    uint8_t pin = 0;
    OutputPolarity polarity = OutputPolarity::ActiveHigh;
    SliderCallback sliderCallback;
    ButtonCallback buttonCallback;
    NumberCallback numberCallback;
    TextCallback textCallback;
  };

  String name_;
  std::vector<ControlRegistration> controls_;
  bool hasCameraServo_ = false;
  bool hasHeadlight_ = false;
  bool hasLaser_ = false;
  RoverCameraServoConfig cameraServo_;
  RoverDigitalOutputConfig headlight_;
  RoverDigitalOutputConfig laser_;
  Servo* servos_[TOTAL_PINS] = {};

  // The returned registration is valid only until the next control is added.
  ControlRegistration& addControl(const String& name, ControlType type, OutputType output);
  ControlRegistration& addRangeControl(const String& name, ControlType type, OutputType output, int minimum, int maximum);
  void applyInitialState(const RoverDigitalOutputConfig& config);
  void buildAndSendDescription();
  void dispatchCustomControl(byte argc, byte* argv);
  void writeDigitalPin(byte pin, bool enabled);
  void attachServo(byte pin, int minimumPulseMicroseconds = -1, int maximumPulseMicroseconds = -1);
  void detachServo(byte pin);

  static RoverPeripheralFirmata* instance_;
  static void digitalPinValueCallback(byte pin, int value);
  static void systemResetCallback();
};
