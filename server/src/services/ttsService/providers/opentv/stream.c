#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "tvtts.h"

#define RATE 11025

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
    if (argc != 3)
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
    tvtts_synth *synth = tvtts_create(RATE);
    if (!synth)
        return 1;
    tvtts_set_voice(synth, voice);

    // Streaming WAV header for mono PCM16 on the little-endian server.
    const unsigned char header[] = {
        'R','I','F','F',255,255,255,255,'W','A','V','E',
        'f','m','t',' ',16,0,0,0,1,0,1,0,
        RATE & 255,RATE >> 8,0,0,(RATE * 2) & 255,(RATE * 2) >> 8,0,0,
        2,0,16,0,'d','a','t','a',255,255,255,255
    };
    size_t samples = 0;
    int result = fwrite(header, 1, sizeof(header), stdout) == sizeof(header)
        ? tvtts_speak_utf8(synth, argv[2], write_audio, &samples) : -1;
    tvtts_destroy(synth);
    return result != 0 || samples == 0;
}
