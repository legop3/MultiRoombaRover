#include <stdatomic.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <dtk/ttsapi.h>

static LPTTS_HANDLE_T engine;
static int moonbase;
static int volume = 100;
static atomic_int failed;
static int have_last;
static int16_t last_sample;

static void write_buffer(LPTTS_BUFFER_T buffer)
{
    if (!buffer || failed) return;
    size_t count = buffer->dwBufferLength / sizeof(int16_t);
    const int16_t *samples = (const int16_t *)buffer->lpData;
    if (!moonbase && volume == 100) {
        failed = fwrite(samples, sizeof(*samples), count, stdout) != count;
    } else if (!moonbase) {
        // DECtalk's device volume controls do not affect memory output.
        int16_t *scaled = (int16_t *)buffer->lpData;
        for (size_t i = 0; i < count; i++)
            scaled[i] = samples[i] * volume / 100;
        failed = fwrite(scaled, sizeof(*scaled), count, stdout) != count;
    } else {
        // WebSpeak repeats each sample four times except for the final sample.
        for (size_t i = 0; i < count && !failed; i++) {
            if (have_last) {
                int16_t repeated[] = {last_sample, last_sample, last_sample, last_sample};
                failed = fwrite(repeated, sizeof(last_sample), 4, stdout) != 4;
            }
            last_sample = samples[i] * volume / 100;
            have_last = 1;
        }
    }
    if (fflush(stdout) != 0) failed = 1;
}

static void on_buffer(LONG unused, LONG parameter, DWORD user, UINT message)
{
    (void)unused;
    (void)user;
    if (message != TTS_MSG_BUFFER) return;
    LPTTS_BUFFER_T buffer = (LPTTS_BUFFER_T)(intptr_t)parameter;
    write_buffer(buffer);
    TextToSpeechAddBuffer(engine, buffer);
}

int main(int argc, char **argv)
{
    if (argc != 5 && argc != 9) return 1;
    if (argc == 9) volume = atoi(argv[6]);
    moonbase = !strcmp(argv[2], "moonbase_alpha");
    unsigned rate = moonbase ? 44100 : 11025;
    const unsigned char header[] = {
        'R','I','F','F',255,255,255,255,'W','A','V','E',
        'f','m','t',' ',16,0,0,0,1,0,1,0,
        rate & 255,rate >> 8,0,0,(rate * 2) & 255,((rate * 2) >> 8) & 255,(rate * 2) >> 16,0,
        2,0,16,0,'d','a','t','a',255,255,255,255
    };
    if (TextToSpeechStartup(&engine, WAVE_MAPPER, DO_NOT_USE_AUDIO_DEVICE, on_buffer, 0) != MMSYSERR_NOERROR) {
        fputs("DECtalk startup failed\n", stderr);
        return 1;
    }
    if (TextToSpeechOpenInMemory(engine, WAVE_FORMAT_1M16) != MMSYSERR_NOERROR) {
        fputs("DECtalk memory output failed\n", stderr);
        TextToSpeechShutdown(engine);
        return 1;
    }
    int16_t pcm[4][512];
    TTS_BUFFER_T buffers[4] = {0};
    for (size_t i = 0; i < 4; i++) {
        buffers[i].lpData = (char *)pcm[i];
        buffers[i].dwMaximumBufferLength = sizeof(pcm[i]);
        if (TextToSpeechAddBuffer(engine, &buffers[i]) != MMSYSERR_NOERROR) failed = 1;
    }
    if (!failed) {
        char prefix[96];
        char pitch_command[32] = "";
        char range_command[32] = "";
        if (argc == 9) {
            if (*argv[7])
                snprintf(pitch_command, sizeof(pitch_command), "[:dv ap %d]", atoi(argv[7]));
            if (*argv[8])
                snprintf(range_command, sizeof(range_command), "[:dv pr %d]", atoi(argv[8]));
            if (*argv[5] && TextToSpeechSetRate(engine, (DWORD)atoi(argv[5])) != MMSYSERR_NOERROR)
                failed = 1;
        }
        snprintf(prefix, sizeof(prefix), "[:n%c]%s%s%s", argv[1][0],
                 strcmp(argv[3], "on") ? "" : "[:phone on]", pitch_command, range_command);
        if (failed || fwrite(header, 1, sizeof(header), stdout) != sizeof(header) ||
                 TextToSpeechSpeak(engine, prefix, TTS_FORCE) != MMSYSERR_NOERROR ||
                 TextToSpeechSpeak(engine, argv[4], TTS_NORMAL) != MMSYSERR_NOERROR ||
                 TextToSpeechSpeak(engine, "        ", TTS_FORCE) != MMSYSERR_NOERROR ||
                 TextToSpeechSync(engine) != MMSYSERR_NOERROR)
            failed = 1;
        LPTTS_BUFFER_T tail = NULL;
        if (TextToSpeechReturnBuffer(engine, &tail) == MMSYSERR_NOERROR) write_buffer(tail);
        if (have_last && fwrite(&last_sample, sizeof(last_sample), 1, stdout) != 1) failed = 1;
    }
    TextToSpeechCloseInMemory(engine);
    TextToSpeechShutdown(engine);
    return failed || fflush(stdout) != 0;
}
