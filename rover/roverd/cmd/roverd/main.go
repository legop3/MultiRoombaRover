package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"os"
	"os/signal"
	"sync/atomic"
	"syscall"
	"time"

	roverd "multiroombarover/rover/roverd"
)

func main() {
	var cfgPath string
	var repoPath string
	flag.StringVar(&repoPath, "repo", "/opt/roverd", "managed repository checkout")
	flag.StringVar(&cfgPath, "config", "/etc/roverd.json", "path to roverd JSON configuration")
	printDefaults := flag.Bool("print-default-config", false, "print a complete initial JSON configuration and exit")
	printProfiles := flag.Bool("print-media-profiles", false, "read and print media profiles without running commands")
	printSchema := flag.Bool("print-config-schema", false, "print the configuration JSON Schema and exit")
	checkConfig := flag.Bool("check-config", false, "validate configuration without opening hardware or connecting")
	flag.Parse()
	if *printProfiles {
		profiles, err := roverd.LoadMediaProfiles(repoPath)
		if err != nil {
			log.Fatal(err)
		}
		data, _ := json.MarshalIndent(profiles, "", "  ")
		fmt.Println(string(data))
		return
	}
	if *printDefaults {
		data, _ := json.MarshalIndent(roverd.DefaultConfig(), "", "  ")
		fmt.Println(string(data))
		return
	}
	if *printSchema {
		fmt.Println(string(roverd.ConfigurationSchema()))
		return
	}
	cfg, err := roverd.LoadConfig(cfgPath)
	if err != nil {
		log.Fatalf("load config: %v", err)
	}
	if *checkConfig {
		profiles, err := roverd.LoadMediaProfiles(repoPath)
		if err != nil {
			log.Fatalf("load media profiles: %v", err)
		}
		if _, err := roverd.ResolveAudio(cfg, profiles); err != nil {
			log.Fatalf("resolve audio routing: %v", err)
		}
		fmt.Println("Configuration valid")
		return
	}
	if run(cfg, cfgPath, repoPath) {
		executable, err := os.Executable()
		if err != nil {
			log.Fatal(err)
		}
		if err := syscall.Exec(executable, os.Args, os.Environ()); err != nil {
			log.Fatalf("restart roverd: %v", err)
		}
	}
}

func run(cfg *roverd.Config, cfgPath, repoPath string) bool {
	ctx, cancel := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer cancel()
	logger := log.New(os.Stdout, "roverd: ", log.LstdFlags|log.Lmicroseconds|log.LUTC)
	events := make(chan roverd.RoverEvent, 128)
	console := roverd.NewConsoleNotifier(logger)
	console.SetEvents(events)
	var restarting atomic.Bool
	management := roverd.NewManagementClient(cfg, cfgPath, events, logger, func() { restarting.Store(true); cancel() })
	media, err := roverd.NewMediaSupervisor(cfg, repoPath, events, logger)
	if err != nil {
		console.Notify(fmt.Sprintf("Media profiles unavailable: %v", err))
	}
	management.SetMedia(media)
	management.SetRepository(repoPath)
	managementDone := make(chan struct{})
	go func() { defer close(managementDone); management.Run(ctx) }()
	if media != nil {
		media.Start(ctx)
		defer media.Stop()
	}
	if err := runHardware(ctx, cfg, events, management, media, logger, console); err != nil {
		console.Notify(fmt.Sprintf("Hardware unavailable: %v. Management remains connected.", err))
	}
	<-ctx.Done()
	<-managementDone
	return restarting.Load()
}

func runHardware(ctx context.Context, cfg *roverd.Config, eventStream chan roverd.RoverEvent, management *roverd.ManagementClient, mediaSupervisor *roverd.MediaSupervisor, logger *log.Logger, console *roverd.ConsoleNotifier) error {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	serialPort, err := roverd.OpenSerial(cfg.Serial)
	if err != nil {
		return fmt.Errorf("open serial: %w", err)
	}
	defer serialPort.Close()
	stopBRC := startSerialBRC(ctx, cfg.PiGPIO.BRC, serialPort, logger, console)
	defer stopBRC()

	// Peripheral discovery is intentionally a boot-time operation. The manager
	// keeps successful USB ports open across server WebSocket reconnects and is
	// rebuilt only when the roverd process itself restarts.
	peripherals, err := roverd.DiscoverPeripheralManager(ctx, cfg.Serial.Device, logger)
	if err != nil {
		console.Notify(fmt.Sprintf("Rover peripheral startup failed: %v", err))
		return fmt.Errorf("discover rover peripherals: %w", err)
	}
	defer peripherals.Close()

	sensorFrames := make(chan []byte, 8)
	sensorSamples := make(chan roverd.SensorSample, 8)

	streamer := roverd.NewSensorStreamer(serialPort, sensorFrames, sensorSamples, logger)
	go streamer.Run(ctx)

	adapter := roverd.NewSerialAdapter(serialPort, logger)

	// Resolve roles across external and internal peripherals without transport priority.
	hardwareControllers := roverd.ResolveRoverHardwareControllers(cfg, peripherals, logger)
	defer hardwareControllers.Close()
	if err := peripherals.StartInternal(ctx); err != nil {
		logger.Printf("internal peripheral: %v", err)
		console.Notify(fmt.Sprintf("Pi GPIO background function unavailable: %v", err))
	}
	for _, message := range peripherals.StartupBroadcasts() {
		console.Notify(message)
	}

	for _, message := range hardwareControllers.StartupBroadcasts() {
		console.Notify(message)
	}

	go reportPeripheralFailures(ctx, peripherals, console)

	client := roverd.NewWSClient(cfg, adapter, sensorFrames, eventStream, mediaSupervisor, hardwareControllers.CameraServo, hardwareControllers.Headlight, hardwareControllers.Laser, peripherals, logger, console)
	go client.ObserveHardware(ctx, sensorSamples)

	if !management.SetRuntime(client, mediaSupervisor) {
		return nil
	}
	defer client.PrepareShutdown()

	// The control loop is ready after startup resolution. Individual unavailable
	// peripheral roles have already been reported and do not prevent connection.
	console.Notify("roverd started and hardware initialization completed.")
	defer console.Notify("roverd stopped.")

	stayConnected(ctx, client, logger)
	return nil
}

// startSerialBRC keeps the Roomba awake through a serial control line, when that
// is how it is wired. It returns what stops it again.
func startSerialBRC(ctx context.Context, cfg roverd.BRCConfig, port roverd.ModemLines, logger *log.Logger, console *roverd.ConsoleNotifier) (stop func()) {
	if !cfg.Enabled || cfg.Output == "gpio" {
		return func() {}
	}
	pulser, err := roverd.NewSerialBRCPulser(cfg, port, logger)
	if err != nil {
		console.Notify(fmt.Sprintf("BRC keepalive unavailable on %s: %v", cfg.Output, err))
		return func() {}
	}
	pulseCtx, stopPulse := context.WithCancel(ctx)
	pulser.Start(pulseCtx)
	return func() { stopPulse(); pulser.Close() }
}

// A peripheral is never hot-reconnected. Report the first terminal serial
// failure for each discovered board and tell the local operator exactly what
// recovery action the fixed boot-time lifecycle requires.
func reportPeripheralFailures(ctx context.Context, peripherals *roverd.PeripheralManager, console *roverd.ConsoleNotifier) {
	for {
		select {
		case failure := <-peripherals.Failures():
			console.Notify(fmt.Sprintf(
				"Rover peripheral %q (%s) disconnected: %v. Reconnect it and restart roverd.",
				failure.Name,
				failure.ID,
				failure.Err,
			))
		case <-ctx.Done():
			return
		}
	}
}

// stayConnected reconnects to the server until roverd stops, waiting longer
// after each lost connection.
func stayConnected(ctx context.Context, client *roverd.WSClient, logger *log.Logger) {
	retryDelay := time.Second
	for ctx.Err() == nil {
		if err := client.Run(ctx); err != nil {
			logger.Printf("websocket loop ended: %v", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(retryDelay):
		}
		if retryDelay < 30*time.Second {
			retryDelay *= 2
		}
	}
}
