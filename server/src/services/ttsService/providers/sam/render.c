#include <ctype.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "reciter.h"
#include "sam.h"

// Required by the upstream renderer when built without its CLI.
int debug;

int main(int argc, char **argv)
{
    if (argc != 7 || strlen(argv[6]) > 64)
        return 1;

    // SAM's reciter and phoneme tables have fixed-size buffers.
    unsigned char input[256] = {0};
    size_t length = strlen(argv[6]);
    for (size_t i = 0; i < length; i++)
        input[i] = (unsigned char)toupper((unsigned char)argv[6][i]);
    int phonetic = strcmp(argv[5], "text") != 0;
    input[length] = phonetic ? 155 : '[';
    if (!phonetic && !TextToPhonemes(input))
        return 1;

    SetInput((char *)input);
    SetSpeed((unsigned char)atoi(argv[1]));
    SetPitch((unsigned char)atoi(argv[2]));
    SetMouth((unsigned char)atoi(argv[3]));
    SetThroat((unsigned char)atoi(argv[4]));
    if (!strcmp(argv[5], "sing"))
        EnableSingmode();
    if (!SAMMain())
        return 1;

    // The renderer returns unsigned 8-bit samples after each phrase.
    const unsigned char *samples = (unsigned char *)GetBuffer();
    int count = GetBufferLength() / 50;
    for (int i = 0; i < count; i++) {
        int16_t pcm = (samples[i] - 128) * 256;
        if (fwrite(&pcm, sizeof(pcm), 1, stdout) != 1)
            return 1;
    }
    return count <= 0 || fflush(stdout) != 0;
}
