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

            Is("plain argument", Cli.Quote("abc"), "abc");
            Is("spaces", Cli.Quote("a b"), "\"a b\"");
            Is("quotes", Cli.Quote("say \"hi\""), "\"say \\\"hi\\\"\"");
            Is("backslash at the end", Cli.Quote("a b\\"), "\"a b\\\\\"");
            Is("empty", Cli.Quote(""), "\"\"");

            // the example from RFC 7636, appendix B
            Is("PKCE challenge", Account.Challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
            Is("client id", Account.GoodClient("0123456789abcdef0123456789abcdef"), true);
            Is("not a client id", Account.GoodClient("0123456789abcdef0123456789abcde&"), false);
            Is("sign-in answer", Account.Query("GET /callback?code=a%2Fb&state=x HTTP/1.1")["code"], "a/b");
            Is("no answer", Account.Query("GET /favicon.ico HTTP/1.1").Count, 0);
            Is("api path", Account.GoodPath("/me/library?uris=spotify%3Atrack%3A1"), true);
            Is("api path to elsewhere", Account.GoodPath("//example.com/x") || Account.GoodPath("/../x") || Account.GoodPath("@example.com/") || Account.GoodPath("/me x"), false);

            Console.WriteLine(failed == 0 ? "All tests passed" : failed + " failed");
            return failed;
        }
    }
}
