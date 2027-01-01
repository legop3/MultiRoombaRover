#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <RHVoice.h>

static int write_header(int rate, void *user_data)
{
    int *sample_rate = user_data;
    if (*sample_rate)
        return rate == *sample_rate;
    *sample_rate = rate;
    unsigned bytes_per_second = rate * 2;
    const unsigned char header[] = {
        'R','I','F','F',255,255,255,255,'W','A','V','E',
        'f','m','t',' ',16,0,0,0,1,0,1,0,
        rate & 255,rate >> 8,0,0,bytes_per_second & 255,bytes_per_second >> 8,bytes_per_second >> 16,0,
        2,0,16,0,'d','a','t','a',255,255,255,255
    };
    return fwrite(header, 1, sizeof(header), stdout) == sizeof(header);
}

static int write_samples(const short *samples, unsigned count, void *user_data)
{
    (void)user_data;
    return fwrite(samples, sizeof(*samples), count, stdout) == count && fflush(stdout) == 0;
}

int main(int argc, char **argv)
{
    if (argc != 2 && argc != 7)
        return 1;
    RHVoice_init_params init = {
        .callbacks = { .set_sample_rate = write_header, .play_speech = write_samples },
    };
    RHVoice_tts_engine engine = RHVoice_new_tts_engine(&init);
    if (!engine) {
        fputs("Could not initialize RHVoice\n", stderr);
        return 1;
    }
    int ok = 0;
    if (argc == 2 && !strcmp(argv[1], "--voices")) {
        unsigned count = RHVoice_get_number_of_voices(engine);
        const RHVoice_voice_info *voices = RHVoice_get_voices(engine);
        for (unsigned i = 0; i < count; ++i)
            puts(voices[i].name);
        ok = count > 0;
    } else if (argc == 7) {
        int rate = 0;
        RHVoice_synth_params params = {
            .voice_profile = argv[1],
            .relative_rate = atof(argv[2]),
            .relative_pitch = atof(argv[3]),
            .relative_volume = 1,
            .punctuation_mode = !strcmp(argv[4], "all") ? RHVoice_punctuation_all
                : !strcmp(argv[4], "none") ? RHVoice_punctuation_none : RHVoice_punctuation_default,
        };
        int characters = !strcmp(argv[5], "characters");
        if (characters)
            params.capitals_mode = RHVoice_capitals_word;
        RHVoice_message message = RHVoice_new_message(engine, argv[6], strlen(argv[6]),
            characters ? RHVoice_message_characters : RHVoice_message_text, &params, &rate);
        if (message) {
            ok = RHVoice_speak(message) && rate > 0;
            RHVoice_delete_message(message);
        }
    }
    RHVoice_delete_tts_engine(engine);
    if (!ok)
        fputs("RHVoice did not produce output\n", stderr);
    return !ok;
}
