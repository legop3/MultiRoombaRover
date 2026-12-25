#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <flite/flite.h>

cst_voice *register_cmu_us_kal(const char *dir);
cst_voice *register_cmu_us_kal16(const char *dir);
cst_voice *register_cmu_us_awb(const char *dir);
cst_voice *register_cmu_us_rms(const char *dir);
cst_voice *register_cmu_us_slt(const char *dir);
void usenglish_init(cst_voice *v);
cst_lexicon *cmulex_init(void);
void cmu_indic_lang_init(cst_voice *v);
cst_lexicon *cmu_indic_lex_init(void);

#define VOICE_DIR "/usr/local/lib/roverd/tts/flite/voices/"

// Downloaded .flitevox voices are loaded by catalog name. Names are limited
// to the characters the catalog uses so the argument cannot escape VOICE_DIR.
static cst_voice *load_voice_file(const char *name)
{
    char path[256];
    if (!*name || strspn(name, "abcdefghijklmnopqrstuvwxyz_") != strlen(name) ||
        snprintf(path, sizeof(path), VOICE_DIR "%s.flitevox", name) >= (int)sizeof(path))
        return NULL;
    return flite_voice_load(path);
}

struct output {
    int started;
    int failed;
};

static int write_chunk(const cst_wave *wave, int start, int size, int last,
                       cst_audio_streaming_info *info)
{
    struct output *out = info->userdata;
    (void)last;
    if (!size)
        return CST_AUDIO_STREAM_CONT;
    if (!out->started) {
        // The Fedora server image is little-endian. Unknown WAV lengths
        // let FFmpeg read the samples through EOF without seeking.
        uint32_t rate = wave->sample_rate;
        uint32_t bytes_per_second = rate * 2;
        unsigned char header[] = {
            'R','I','F','F',255,255,255,255,'W','A','V','E',
            'f','m','t',' ',16,0,0,0,1,0,1,0,
            0,0,0,0,0,0,0,0,2,0,16,0,'d','a','t','a',255,255,255,255
        };
        memcpy(header + 24, &rate, sizeof(rate));
        memcpy(header + 28, &bytes_per_second, sizeof(bytes_per_second));
        if (fwrite(header, 1, sizeof(header), stdout) != sizeof(header))
            goto failed;
        out->started = 1;
    }
    if (fwrite(wave->samples + start, sizeof(short), size, stdout) == (size_t)size &&
        fflush(stdout) == 0)
        return CST_AUDIO_STREAM_CONT;
failed:
    out->failed = 1;
    return CST_AUDIO_STREAM_STOP;
}

int main(int argc, char **argv)
{
    if (argc != 3 && argc != 6)
        return 1;
    flite_init();
    // Voice files name the language modules they need at load time.
    flite_add_lang("eng", usenglish_init, cmulex_init);
    flite_add_lang("usenglish", usenglish_init, cmulex_init);
    flite_add_lang("cmu_indic_lang", cmu_indic_lang_init, cmu_indic_lex_init);
    cst_voice *voice = NULL;
    if (!strcmp(argv[1], "kal"))
        voice = register_cmu_us_kal(NULL);
    else if (!strcmp(argv[1], "kal16"))
        voice = register_cmu_us_kal16(NULL);
    else if (!strcmp(argv[1], "awb"))
        voice = register_cmu_us_awb(NULL);
    else if (!strcmp(argv[1], "rms"))
        voice = register_cmu_us_rms(NULL);
    else if (!strcmp(argv[1], "slt"))
        voice = register_cmu_us_slt(NULL);
    else
        voice = load_voice_file(argv[1]);
    if (!voice) {
        fprintf(stderr, "Unknown Flite voice: %s\n", argv[1]);
        return 1;
    }
    if (argc == 6) {
        feat_set_float(voice->features, "duration_stretch", atof(argv[3]));
        if (*argv[4])
            feat_set_float(voice->features, "int_f0_target_mean", atof(argv[4]));
        if (*argv[5])
            feat_set_float(voice->features, "int_f0_target_stddev", atof(argv[5]));
    }
    struct output out = {0};
    cst_audio_streaming_info *info = new_audio_streaming_info();
    info->asc = write_chunk;
    info->userdata = &out;
    feat_set(voice->features, "streaming_info", audio_streaming_info_val(info));
    flite_text_to_speech(argv[2], voice, "stream");
    if (!out.started || out.failed) {
        fputs("Flite failed to stream audio\n", stderr);
        return 1;
    }
    return 0;
}
