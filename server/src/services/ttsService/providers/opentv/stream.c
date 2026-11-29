#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "tvtts.h"

static int TVTTS_CALL write_audio(const tvtts_event *event, void *user)
{
    size_t *samples = user;
    if (event->type != TVTTS_AUDIO)
        return 0;
    *samples += event->count;
    return fwrite(event->samples, sizeof(int16_t), event->count, stdout) != event->count ||
           fflush(stdout) != 0;
}

int main(int argc, char **argv)
{
    if (argc == 2 && !strcmp(argv[1], "--voices")) {
        for (int i = 0; i < tvtts_voice_count(); ++i)
            printf("%s (%s)\n", tvtts_voice_name(i), tvtts_voice_language(i));
        return 0;
    }
    if (argc != 3 && argc != 9)
        return 1;

    int voice = 0;
    for (; voice < tvtts_voice_count(); ++voice) {
        char label[128];
        snprintf(label, sizeof(label), "%s (%s)", tvtts_voice_name(voice), tvtts_voice_language(voice));
        if (!strcmp(label, argv[1]))
            break;
    }
    if (voice == tvtts_voice_count()) {
        fputs("Unknown OpenTV voice\n", stderr);
        return 1;
    }
    unsigned rate = argc == 9 ? (unsigned)atoi(argv[3]) : 11025;
    if (argc == 9)
        tvtts_set_extensions((uint32_t)strtoul(argv[7], NULL, 10));
    tvtts_synth *synth = tvtts_create(rate);
    if (!synth)
        return 1;
    tvtts_set_voice(synth, voice);
    if (argc == 9) {
        if (*argv[4]) tvtts_set_rate(synth, atoi(argv[4]));
        if (*argv[5]) tvtts_set_pitch(synth, atoi(argv[5]));
        tvtts_set_volume(synth, (uint32_t)strtoul(argv[6], NULL, 10));
    }

    // Streaming WAV header for mono PCM16 on the little-endian server.
    const unsigned char header[] = {
        'R','I','F','F',255,255,255,255,'W','A','V','E',
        'f','m','t',' ',16,0,0,0,1,0,1,0,
        rate & 255,rate >> 8,0,0,(rate * 2) & 255,(rate * 2) >> 8,0,0,
        2,0,16,0,'d','a','t','a',255,255,255,255
    };
    size_t samples = 0;
    int result = -1;
    if (fwrite(header, 1, sizeof(header), stdout) == sizeof(header)) {
        if (argc == 9 && !strcmp(argv[8], "phonemes"))
            result = tvtts_speak_phonemes(synth, argv[2], write_audio, &samples);
        else
            result = tvtts_speak_utf8(synth, argv[2], write_audio, &samples);
    }
    tvtts_destroy(synth);
    return result != 0 || samples == 0;
}
