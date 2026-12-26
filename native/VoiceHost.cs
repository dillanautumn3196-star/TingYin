using System;
using System.IO;
using System.Text;
using System.Linq;
using System.Speech.Synthesis;

// A separate local SAPI process. Text is read as plain UTF-8 from stdin.
class VoiceHost {
    static int Main(string[] args) {
        try {
            var text = new StreamReader(Console.OpenStandardInput(), Encoding.UTF8).ReadToEnd();
            if (text.Length > 2048 || String.IsNullOrWhiteSpace(text)) return 3;
            string code = args.Length == 1 && args[0] == "zh" ? "zh" : "en";
            using (var synth = new SpeechSynthesizer())
            using (var audio = new MemoryStream()) {
                var match = synth.GetInstalledVoices().FirstOrDefault(x => x.Enabled && x.VoiceInfo.Culture.TwoLetterISOLanguageName == code);
                if (match == null) return 4;
                synth.SelectVoice(match.VoiceInfo.Name);
                synth.SetOutputToWaveStream(audio);
                synth.Speak(text);
                synth.SetOutputToNull();
                audio.WriteTo(Console.OpenStandardOutput());
                return 0;
            }
        } catch (Exception e) { Console.Error.WriteLine(e.GetType().Name+" "+e.HResult); return 1; }
    }
}
