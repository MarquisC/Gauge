using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Text.RegularExpressions;

namespace Gauge {
    internal static class SpriteRequests {
        static readonly string repository = ReadRepository() ?? "https://github.com/MarquisC/Gauge";

        static string ReadRepository() {
            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("GaugeRepository.txt")) {
                if (stream == null) return null;
                using (var reader = new StreamReader(stream)) return NormalizeRepository(reader.ReadToEnd());
            }
        }

        internal static string NormalizeRepository(string value) {
            if (String.IsNullOrWhiteSpace(value)) return null;
            string candidate = value.Trim();
            if (candidate.StartsWith("git@github.com:", StringComparison.OrdinalIgnoreCase))
                candidate = "https://github.com/" + candidate.Substring("git@github.com:".Length);
            if (candidate.StartsWith("ssh://git@github.com/", StringComparison.OrdinalIgnoreCase))
                candidate = "https://github.com/" + candidate.Substring("ssh://git@github.com/".Length);
            Uri uri;
            if (!Uri.TryCreate(candidate, UriKind.Absolute, out uri) || uri.Scheme != Uri.UriSchemeHttps ||
                !uri.Host.Equals("github.com", StringComparison.OrdinalIgnoreCase) || !String.IsNullOrEmpty(uri.UserInfo) ||
                !String.IsNullOrEmpty(uri.Query) || !String.IsNullOrEmpty(uri.Fragment) || !uri.IsDefaultPort) return null;
            string path = uri.AbsolutePath.Trim('/');
            if (path.EndsWith(".git", StringComparison.OrdinalIgnoreCase)) path = path.Substring(0, path.Length - 4);
            if (!Regex.IsMatch(path, @"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")) return null;
            return "https://github.com/" + path;
        }

        internal static string Title(string deviceName) {
            return "Sprite request: " + deviceName;
        }

        internal static string Body(string deviceName) {
            return "Please add a product sprite and device-name alias for this Bluetooth device.\n\n" +
                "Bluetooth display name: " + deviceName + "\n\n" +
                "Product model / reference image (optional):\n";
        }

        internal static string Draft(string deviceName) {
            return Title(deviceName) + "\n\n" + Body(deviceName);
        }

        internal static string DraftUrl(string repositoryUrl, string deviceName) {
            string normalized = NormalizeRepository(repositoryUrl);
            if (normalized == null) return null;
            return normalized + "/issues/new?template=sprite-request.md&title=" + Uri.EscapeDataString(Title(deviceName)) +
                "&body=" + Uri.EscapeDataString(Body(deviceName));
        }

        internal static bool OpenDraft(string deviceName) {
            string url = DraftUrl(repository, deviceName);
            if (url == null) return false;
            try {
                Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
                return true;
            } catch (System.ComponentModel.Win32Exception) { return false; }
            catch (InvalidOperationException) { return false; }
        }

        internal static bool HasRepository { get { return repository != null; } }
    }
}
