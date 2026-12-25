// The parts of the updater and the CLI caller that can go wrong quietly. Run by test.ps1 and on every push.
using System;

namespace Peegify
{
    internal static class UpdateTests
    {
        private static int failed;
        private static void Is(string what, object got, object want)
        {
            if (Equals(got, want)) return;
            failed++;
            Console.WriteLine("FAILED  " + what + ": got " + (got ?? "null") + ", wanted " + (want ?? "null"));
        }
        private static string Api(string tag, params string[] urls)
        {
            string a = "";
            foreach (string u in urls) a += (a == "" ? "" : ",") + "{\"browser_download_url\":\"" + u + "\"}";
            return "{\"tag_name\":\"" + tag + "\",\"assets\":[" + a + "]}";
        }

        private static int Main()
        {
            const string home = "https://github.com/EMBoots/peegify/releases/download/v1.2.3/";
            string hash = new string('a', 64);

            Is("newer", Updates.Newer("0.10.0", "0.9.9"), true);
            Is("same is not newer", Updates.Newer("0.1.0", "0.1.0"), false);
            Is("older", Updates.Newer("0.1.0", "0.2.0"), false);
            Is("nonsense is not newer", Updates.Newer("", "0.1.0"), false);
            Is("tag", Updates.CleanVersion("v1.2.3"), "1.2.3");
            Is("tag with a path in it", Updates.CleanVersion("v1.2.3/../x"), null);

            Release r = Updates.FromApi(Api("v1.2.3", home + "Peegify-1.2.3-setup.exe", home + "SHA256SUMS.txt"));
            Is("release", r != null && r.Version == "1.2.3" && r.SetupUrl == home + "Peegify-1.2.3-setup.exe", true);
            Is("release without checksums", Updates.FromApi(Api("v1.2.3", home + "Peegify-1.2.3-setup.exe")), null);
            Is("installer from somewhere else", Updates.FromApi(Api("v1.2.3", "https://example.com/Peegify-1.2.3-setup.exe", home + "SHA256SUMS.txt")), null);
            Is("another repo", Updates.Trusted("https://github.com/EMBoots/peegify-evil/releases/download/v1.2.3/x"), false);

            r = Updates.FromSums(hash + "  Peegify-1.2.3-setup.exe\r\n");
            Is("release from checksums", r != null && r.SetupUrl == home + "Peegify-1.2.3-setup.exe", true);
            Is("a web page is not a checksum file", Updates.FromSums("<html>nope</html>"), null);
            Is("hash", Updates.HashFor("b" + hash.Substring(1) + "  other.exe\n" + hash + "  Peegify-1.2.3-setup.exe\n", "Peegify-1.2.3-setup.exe"), hash);
            Is("no hash", Updates.HashFor(hash + "  other.exe\n", "Peegify-1.2.3-setup.exe"), null);

            Is("quality lossless", Cli.QualityIn("a=1\r\naudio.play_bitrate_enumeration=4\r\naudio.play_bitrate_non_metered_enumeration=5\r\n"), 5);
            Is("quality, older settings", Cli.QualityIn("audio.play_bitrate_enumeration=3\n"), 3);
            Is("quality never changed", Cli.QualityIn("audio.sync_bitrate_enumeration=5\n"), 0);
            Is("quality unknown", Cli.QualityIn(""), -1);
            Is("short list", Cli.IsShort(new[] { "playlist", "get", "x", "--limit", "100", "--format", "json" }), true);
            Is("long list", Cli.IsShort(new[] { "playlist", "get", "x", "--limit", "10000" }), false);
            Is("no limit", Cli.IsShort(new[] { "playlist", "add", "x", "y" }), false);
            Is("plain argument", Cli.Quote("abc"), "abc");
            Is("spaces", Cli.Quote("a b"), "\"a b\"");
            Is("quotes", Cli.Quote("say \"hi\""), "\"say \\\"hi\\\"\"");
            Is("backslash at the end", Cli.Quote("a b\\"), "\"a b\\\\\"");
            Is("empty", Cli.Quote(""), "\"\"");

            Console.WriteLine(failed == 0 ? "All tests passed" : failed + " failed");
            return failed;
        }
    }
}
