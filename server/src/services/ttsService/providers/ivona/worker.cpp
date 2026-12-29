// Persistent SAPI5 worker for the Windows IVONA voice engines under Wine.
// Requests and rendered PCM arrive as JSON lines on stdin/stdout so the Node
// warm-worker pool can stream audio and cancel a request by killing the process.
#define INITGUID
#include <windows.h>
#include <objbase.h>
#include <objidl.h>
#include <sapi.h>
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <cwchar>
#include <fcntl.h>
#include <io.h>
#include <iostream>
#include <mutex>
#include <string>
#include <vector>

extern "C" const GUID SPDFID_WaveFormatEx =
    { 0xc31adbae, 0x527f, 0x4ff5, { 0xa2, 0x30, 0xf6, 0x2b, 0xb6, 0x1f, 0xf7, 0x0c } };

namespace {

constexpr int kSampleRate = 22050;
constexpr size_t kChunkBytes = 8192;
std::mutex stdout_mutex;

std::string wide_to_utf8(const std::wstring &value) {
    if (value.empty()) return {};
    int size = WideCharToMultiByte(CP_UTF8, 0, value.data(), static_cast<int>(value.size()),
                                   nullptr, 0, nullptr, nullptr);
    if (size <= 0) return {};
    std::string result(static_cast<size_t>(size), '\0');
    WideCharToMultiByte(CP_UTF8, 0, value.data(), static_cast<int>(value.size()),
                        result.data(), size, nullptr, nullptr);
    return result;
}

bool utf8_to_wide(const std::string &value, std::wstring &result) {
    result.clear();
    if (value.empty()) return true;
    int size = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, value.data(),
                                   static_cast<int>(value.size()), nullptr, 0);
    if (size <= 0) return false;
    result.resize(static_cast<size_t>(size));
    return MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, value.data(),
                               static_cast<int>(value.size()), result.data(), size) > 0;
}

std::string json_escape(const std::string &value) {
    static const char hex[] = "0123456789abcdef";
    std::string result;
    result.reserve(value.size() + 8);
    for (unsigned char ch : value) {
        switch (ch) {
        case '"': result += "\\\""; break;
        case '\\': result += "\\\\"; break;
        case '\b': result += "\\b"; break;
        case '\f': result += "\\f"; break;
        case '\n': result += "\\n"; break;
        case '\r': result += "\\r"; break;
        case '\t': result += "\\t"; break;
        default:
            if (ch < 0x20) {
                result += "\\u00";
                result += hex[ch >> 4];
                result += hex[ch & 15];
            } else {
                result += static_cast<char>(ch);
            }
        }
    }
    return result;
}

void write_line(const std::string &line) {
    std::lock_guard<std::mutex> lock(stdout_mutex);
    std::fwrite(line.data(), 1, line.size(), stdout);
    std::fputc('\n', stdout);
    std::fflush(stdout);
}

void send_error(const std::string &message) {
    write_line("{\"type\":\"error\",\"error\":\"" + json_escape(message) + "\"}");
}

std::string base64_encode(const unsigned char *data, size_t length) {
    static const char table[] =
        "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    std::string result;
    result.reserve(((length + 2) / 3) * 4);
    for (size_t offset = 0; offset < length; offset += 3) {
        unsigned value = static_cast<unsigned>(data[offset]) << 16;
        if (offset + 1 < length) value |= static_cast<unsigned>(data[offset + 1]) << 8;
        if (offset + 2 < length) value |= static_cast<unsigned>(data[offset + 2]);
        result += table[(value >> 18) & 63];
        result += table[(value >> 12) & 63];
        result += offset + 1 < length ? table[(value >> 6) & 63] : '=';
        result += offset + 2 < length ? table[value & 63] : '=';
    }
    return result;
}

void send_audio(const std::vector<unsigned char> &data) {
    write_line("{\"type\":\"audio\",\"data\":\"" +
               base64_encode(data.data(), data.size()) + "\"}");
}

// Wine's SAPI calls Write on the bound ISpStreamFormat as the voice engine
// produces each block. Emit full blocks immediately so playback can begin
// while the utterance is still being synthesized.
class OutputSink final : public ISpStreamFormat {
    LONG ref_count = 1;
    WAVEFORMATEX format{};
    bool emitting = false;
    std::vector<unsigned char> pending;
    ULONGLONG byte_count = 0;
    std::mutex mutex;

public:
    OutputSink() {
        format.wFormatTag = WAVE_FORMAT_PCM;
        format.nChannels = 1;
        format.nSamplesPerSec = kSampleRate;
        format.wBitsPerSample = 16;
        format.nBlockAlign = 2;
        format.nAvgBytesPerSec = kSampleRate * 2;
        format.cbSize = 0;
    }

    void begin(bool emit) {
        std::lock_guard<std::mutex> lock(mutex);
        emitting = emit;
        pending.clear();
        byte_count = 0;
    }

    void end() {
        std::lock_guard<std::mutex> lock(mutex);
        emitting = false;
    }

    void flush() {
        std::lock_guard<std::mutex> lock(mutex);
        if (!pending.empty()) {
            send_audio(pending);
            pending.clear();
        }
    }

    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID iid, void **object) override {
        if (!object) return E_POINTER;
        if (IsEqualIID(iid, IID_IUnknown) || IsEqualIID(iid, IID_IStream) ||
            IsEqualIID(iid, IID_ISpStreamFormat)) {
            *object = static_cast<ISpStreamFormat *>(this);
            AddRef();
            return S_OK;
        }
        *object = nullptr;
        return E_NOINTERFACE;
    }

    ULONG STDMETHODCALLTYPE AddRef() override {
        return static_cast<ULONG>(InterlockedIncrement(&ref_count));
    }

    ULONG STDMETHODCALLTYPE Release() override {
        ULONG count = static_cast<ULONG>(InterlockedDecrement(&ref_count));
        if (!count) delete this;
        return count;
    }

    HRESULT STDMETHODCALLTYPE Read(void *, ULONG, ULONG *) override { return E_NOTIMPL; }

    HRESULT STDMETHODCALLTYPE Write(const void *buffer, ULONG count, ULONG *written) override {
        if (written) *written = count;
        if (!count) return S_OK;
        if (!buffer) return E_POINTER;
        std::lock_guard<std::mutex> lock(mutex);
        byte_count += count;
        if (!emitting) return S_OK;
        const auto *bytes = static_cast<const unsigned char *>(buffer);
        pending.insert(pending.end(), bytes, bytes + count);
        while (pending.size() >= kChunkBytes) {
            std::vector<unsigned char> chunk(pending.begin(), pending.begin() + kChunkBytes);
            pending.erase(pending.begin(), pending.begin() + kChunkBytes);
            send_audio(chunk);
        }
        return S_OK;
    }

    HRESULT STDMETHODCALLTYPE Seek(LARGE_INTEGER, DWORD, ULARGE_INTEGER *) override {
        return E_NOTIMPL;
    }
    HRESULT STDMETHODCALLTYPE SetSize(ULARGE_INTEGER) override { return E_NOTIMPL; }
    HRESULT STDMETHODCALLTYPE CopyTo(IStream *, ULARGE_INTEGER, ULARGE_INTEGER *,
                                     ULARGE_INTEGER *) override { return E_NOTIMPL; }
    HRESULT STDMETHODCALLTYPE Commit(DWORD) override { return S_OK; }
    HRESULT STDMETHODCALLTYPE Revert() override { return E_NOTIMPL; }
    HRESULT STDMETHODCALLTYPE LockRegion(ULARGE_INTEGER, ULARGE_INTEGER, DWORD) override {
        return E_NOTIMPL;
    }
    HRESULT STDMETHODCALLTYPE UnlockRegion(ULARGE_INTEGER, ULARGE_INTEGER, DWORD) override {
        return E_NOTIMPL;
    }
    HRESULT STDMETHODCALLTYPE Stat(STATSTG *stat, DWORD) override {
        if (!stat) return E_POINTER;
        std::memset(stat, 0, sizeof(*stat));
        std::lock_guard<std::mutex> lock(mutex);
        stat->type = STGTY_STREAM;
        stat->cbSize.QuadPart = byte_count;
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE Clone(IStream **) override { return E_NOTIMPL; }

    HRESULT STDMETHODCALLTYPE GetFormat(GUID *guid, WAVEFORMATEX **wave) override {
        if (!guid) return E_POINTER;
        *guid = SPDFID_WaveFormatEx;
        if (wave) {
            *wave = static_cast<WAVEFORMATEX *>(CoTaskMemAlloc(sizeof(WAVEFORMATEX)));
            if (!*wave) return E_OUTOFMEMORY;
            *(*wave) = format;
        }
        return S_OK;
    }
};

class JsonParser {
    const std::string &input;
    size_t position = 0;

    void whitespace() {
        while (position < input.size() &&
               (input[position] == ' ' || input[position] == '\t' ||
                input[position] == '\r' || input[position] == '\n')) {
            position++;
        }
    }

    bool take(char expected) {
        whitespace();
        if (position < input.size() && input[position] == expected) {
            position++;
            return true;
        }
        return false;
    }

    static int hex_digit(char ch) {
        if (ch >= '0' && ch <= '9') return ch - '0';
        if (ch >= 'a' && ch <= 'f') return ch - 'a' + 10;
        if (ch >= 'A' && ch <= 'F') return ch - 'A' + 10;
        return -1;
    }

    bool hex4(unsigned &value) {
        value = 0;
        if (position + 4 > input.size()) return false;
        for (int i = 0; i < 4; i++) {
            int digit = hex_digit(input[position++]);
            if (digit < 0) return false;
            value = (value << 4) | static_cast<unsigned>(digit);
        }
        return true;
    }

    static void append_utf8(std::string &output, unsigned codepoint) {
        if (codepoint <= 0x7f) {
            output += static_cast<char>(codepoint);
        } else if (codepoint <= 0x7ff) {
            output += static_cast<char>(0xc0 | (codepoint >> 6));
            output += static_cast<char>(0x80 | (codepoint & 0x3f));
        } else if (codepoint <= 0xffff) {
            output += static_cast<char>(0xe0 | (codepoint >> 12));
            output += static_cast<char>(0x80 | ((codepoint >> 6) & 0x3f));
            output += static_cast<char>(0x80 | (codepoint & 0x3f));
        } else {
            output += static_cast<char>(0xf0 | (codepoint >> 18));
            output += static_cast<char>(0x80 | ((codepoint >> 12) & 0x3f));
            output += static_cast<char>(0x80 | ((codepoint >> 6) & 0x3f));
            output += static_cast<char>(0x80 | (codepoint & 0x3f));
        }
    }

    bool string(std::string &output) {
        whitespace();
        if (position >= input.size() || input[position] != '"') return false;
        position++;
        output.clear();
        while (position < input.size()) {
            unsigned char ch = static_cast<unsigned char>(input[position++]);
            if (ch == '"') return true;
            if (ch < 0x20) return false;
            if (ch != '\\') {
                output += static_cast<char>(ch);
                continue;
            }
            if (position >= input.size()) return false;
            char escape = input[position++];
            switch (escape) {
            case '"': output += '"'; break;
            case '\\': output += '\\'; break;
            case '/': output += '/'; break;
            case 'b': output += '\b'; break;
            case 'f': output += '\f'; break;
            case 'n': output += '\n'; break;
            case 'r': output += '\r'; break;
            case 't': output += '\t'; break;
            case 'u': {
                unsigned codepoint;
                if (!hex4(codepoint)) return false;
                if (codepoint >= 0xd800 && codepoint <= 0xdbff) {
                    size_t save = position;
                    if (position + 2 <= input.size() && input[position] == '\\' &&
                        input[position + 1] == 'u') {
                        position += 2;
                        unsigned low;
                        if (!hex4(low)) return false;
                        if (low >= 0xdc00 && low <= 0xdfff) {
                            codepoint = 0x10000 + ((codepoint - 0xd800) << 10) + (low - 0xdc00);
                        } else {
                            position = save;
                            codepoint = 0xfffd;
                        }
                    } else {
                        codepoint = 0xfffd;
                    }
                } else if (codepoint >= 0xdc00 && codepoint <= 0xdfff) {
                    codepoint = 0xfffd;
                }
                append_utf8(output, codepoint);
                break;
            }
            default:
                return false;
            }
        }
        return false;
    }

    bool number_token(std::string &token) {
        whitespace();
        size_t start = position;
        if (position < input.size() && input[position] == '-') position++;
        if (position >= input.size()) return false;
        if (input[position] == '0') {
            position++;
        } else if (input[position] >= '1' && input[position] <= '9') {
            while (position < input.size() && input[position] >= '0' && input[position] <= '9') {
                position++;
            }
        } else {
            return false;
        }
        if (position < input.size() && input[position] == '.') {
            position++;
            if (position >= input.size() || input[position] < '0' || input[position] > '9') {
                return false;
            }
            while (position < input.size() && input[position] >= '0' && input[position] <= '9') {
                position++;
            }
        }
        if (position < input.size() && (input[position] == 'e' || input[position] == 'E')) {
            position++;
            if (position < input.size() && (input[position] == '+' || input[position] == '-')) {
                position++;
            }
            if (position >= input.size() || input[position] < '0' || input[position] > '9') {
                return false;
            }
            while (position < input.size() && input[position] >= '0' && input[position] <= '9') {
                position++;
            }
        }
        token = input.substr(start, position - start);
        return true;
    }

    bool literal(const char *text) {
        whitespace();
        size_t length = std::strlen(text);
        if (input.compare(position, length, text) != 0) return false;
        position += length;
        return true;
    }

public:
    explicit JsonParser(const std::string &source) : input(source) {}

    bool skip_value(int depth = 0) {
        if (depth > 32) return false;
        whitespace();
        if (position >= input.size()) return false;
        char ch = input[position];
        if (ch == '"') {
            std::string ignored;
            return string(ignored);
        }
        if (ch == '{') {
            position++;
            whitespace();
            if (position < input.size() && input[position] == '}') {
                position++;
                return true;
            }
            while (true) {
                std::string key;
                if (!string(key) || !take(':') || !skip_value(depth + 1)) return false;
                whitespace();
                if (position < input.size() && input[position] == ',') {
                    position++;
                    continue;
                }
                return take('}');
            }
        }
        if (ch == '[') {
            position++;
            whitespace();
            if (position < input.size() && input[position] == ']') {
                position++;
                return true;
            }
            while (true) {
                if (!skip_value(depth + 1)) return false;
                whitespace();
                if (position < input.size() && input[position] == ',') {
                    position++;
                    continue;
                }
                return take(']');
            }
        }
        if (ch == 't') return literal("true");
        if (ch == 'f') return literal("false");
        if (ch == 'n') return literal("null");
        std::string token;
        return number_token(token);
    }

    bool parse_request(std::string &text, std::string &voice, bool &has_rate, long &rate) {
        text.clear();
        voice.clear();
        has_rate = false;
        rate = 0;
        if (!take('{')) return false;
        whitespace();
        if (position < input.size() && input[position] == '}') {
            position++;
            whitespace();
            return position == input.size();
        }
        while (true) {
            std::string key;
            if (!string(key) || !take(':')) return false;
            if (key == "text") {
                if (!string(text)) return false;
            } else if (key == "voice") {
                if (!string(voice)) return false;
            } else if (key == "rate") {
                whitespace();
                if (position < input.size() && input[position] == 'n') {
                    if (!literal("null")) return false;
                    has_rate = false;
                } else {
                    std::string token;
                    if (!number_token(token)) return false;
                    char *end = nullptr;
                    double value = std::strtod(token.c_str(), &end);
                    if (!end || *end || !std::isfinite(value)) return false;
                    rate = static_cast<long>(std::llround(value));
                    has_rate = true;
                }
            } else if (!skip_value()) {
                return false;
            }
            whitespace();
            if (position < input.size() && input[position] == ',') {
                position++;
                continue;
            }
            if (!take('}')) return false;
            whitespace();
            return position == input.size();
        }
    }
};

struct VoiceEntry {
    std::wstring id;
    std::wstring description;
    ISpObjectToken *token;
};

bool enumerate_voices(std::vector<VoiceEntry> &voices) {
    ISpObjectTokenCategory *category = nullptr;
    IEnumSpObjectTokens *enumerator = nullptr;
    HRESULT hr = CoCreateInstance(CLSID_SpObjectTokenCategory, nullptr, CLSCTX_ALL,
                                  IID_ISpObjectTokenCategory, reinterpret_cast<void **>(&category));
    if (FAILED(hr)) return false;
    hr = category->SetId(SPCAT_VOICES, FALSE);
    if (FAILED(hr) || FAILED(hr = category->EnumTokens(nullptr, nullptr, &enumerator))) {
        category->Release();
        return false;
    }
    category->Release();

    ISpObjectToken *token = nullptr;
    ULONG fetched = 0;
    while (enumerator->Next(1, &token, &fetched) == S_OK) {
        LPWSTR description = nullptr;
        LPWSTR id = nullptr;
        token->GetStringValue(nullptr, &description);
        token->GetId(&id);
        bool ivona = id && std::wcsstr(id, L"IVONA 2 Voice");
        if (ivona) {
            VoiceEntry entry;
            entry.id = id;
            if (description) entry.description = description;
            entry.token = token;
            voices.push_back(entry);
            token->AddRef();
        }
        CoTaskMemFree(description);
        CoTaskMemFree(id);
        token->Release();
    }
    enumerator->Release();
    std::sort(voices.begin(), voices.end(),
              [](const VoiceEntry &left, const VoiceEntry &right) {
                  return left.description < right.description;
              });
    return true;
}

void release_voices(std::vector<VoiceEntry> &voices) {
    for (auto &entry : voices) entry.token->Release();
    voices.clear();
}

std::string hresult_message(const char *action, HRESULT hr) {
    char buffer[96];
    std::snprintf(buffer, sizeof(buffer), "%s failed (0x%08lx)", action,
                  static_cast<unsigned long>(hr));
    return buffer;
}

} // namespace

int wmain(int argc, wchar_t **argv) {
    _setmode(_fileno(stdin), _O_BINARY);
    _setmode(_fileno(stdout), _O_BINARY);

    HRESULT hr = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
    if (FAILED(hr)) {
        std::fprintf(stderr, "CoInitializeEx failed: 0x%08lx\n", static_cast<unsigned long>(hr));
        return 1;
    }

    std::vector<VoiceEntry> voices;
    if (!enumerate_voices(voices) || voices.empty()) {
        std::fprintf(stderr, "No installed IVONA SAPI5 voices found.\n");
        release_voices(voices);
        CoUninitialize();
        return 1;
    }

    if (argc > 1 && std::wcscmp(argv[1], L"--list") == 0) {
        std::string output = "[";
        for (size_t index = 0; index < voices.size(); index++) {
            if (index) output += ",";
            output += "{\"id\":\"" + json_escape(wide_to_utf8(voices[index].id)) +
                      "\",\"description\":\"" +
                      json_escape(wide_to_utf8(voices[index].description)) + "\"}";
        }
        output += "]";
        write_line(output);
        release_voices(voices);
        CoUninitialize();
        return 0;
    }

    ISpVoice *voice = nullptr;
    hr = CoCreateInstance(CLSID_SpVoice, nullptr, CLSCTX_ALL, IID_ISpVoice,
                          reinterpret_cast<void **>(&voice));
    if (FAILED(hr) || !voice) {
        std::fprintf(stderr, "Could not create SAPI voice: 0x%08lx\n", static_cast<unsigned long>(hr));
        release_voices(voices);
        CoUninitialize();
        return 1;
    }

    auto *sink = new OutputSink();
    hr = voice->SetOutput(sink, TRUE);
    if (FAILED(hr)) {
        send_error(hresult_message("SetOutput", hr));
        sink->Release();
        voice->Release();
        release_voices(voices);
        CoUninitialize();
        return 1;
    }

    // Load the default voice's engine before the first real request so an
    // already-warm destination has no first-utterance initialization delay.
    hr = voice->SetVoice(voices.front().token);
    if (SUCCEEDED(hr) && SUCCEEDED(voice->SetRate(0))) {
        sink->begin(false);
        voice->Speak(L"Speech.", SPF_IS_NOT_XML, nullptr);
        sink->end();
    }

    std::string line;
    while (std::getline(std::cin, line)) {
        if (!line.empty() && line.back() == '\r') line.pop_back();
        if (line.empty()) continue;

        std::string text_utf8, voice_utf8;
        bool has_rate = false;
        long rate = 0;
        JsonParser parser(line);
        if (!parser.parse_request(text_utf8, voice_utf8, has_rate, rate)) {
            send_error("Invalid JSON request");
            continue;
        }

        std::wstring text;
        if (!utf8_to_wide(text_utf8, text)) {
            send_error("Text is not valid UTF-8");
            continue;
        }
        std::wstring requested_id;
        if (!voice_utf8.empty() && !utf8_to_wide(voice_utf8, requested_id)) {
            send_error("Voice identifier is not valid UTF-8");
            continue;
        }

        const VoiceEntry *selected = nullptr;
        if (requested_id.empty()) {
            selected = &voices.front();
        } else {
            for (const auto &entry : voices) {
                if (entry.id == requested_id) {
                    selected = &entry;
                    break;
                }
            }
        }
        if (!selected) {
            send_error("Unknown IVONA voice");
            continue;
        }

        if (text.empty()) {
            write_line("{\"type\":\"format\",\"channels\":1,\"bits\":16,\"sampleRate\":22050}");
            write_line("{\"type\":\"done\"}");
            continue;
        }

        hr = voice->SetVoice(selected->token);
        if (FAILED(hr)) {
            send_error(hresult_message("SetVoice", hr));
            continue;
        }
        long clamped_rate = std::max(-10L, std::min(10L, has_rate ? rate : 0L));
        hr = voice->SetRate(clamped_rate);
        if (FAILED(hr)) {
            send_error(hresult_message("SetRate", hr));
            continue;
        }

        write_line("{\"type\":\"format\",\"channels\":1,\"bits\":16,\"sampleRate\":22050}");
        sink->begin(true);
        hr = voice->Speak(text.c_str(), SPF_IS_NOT_XML, nullptr);
        sink->flush();
        sink->end();
        if (FAILED(hr)) {
            send_error(hresult_message("Speak", hr));
        } else {
            write_line("{\"type\":\"done\"}");
        }
    }

    sink->Release();
    voice->Release();
    release_voices(voices);
    CoUninitialize();
    return 0;
}
