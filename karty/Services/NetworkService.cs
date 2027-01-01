using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Text;
using Karty.Models;
using Net.Codecrete.QrCodeGenerator;

namespace Karty.Services;

public sealed class NetworkService
{
    private static readonly string[] IgnoredPrefixes =
    [
        "docker", "podman", "br-", "veth", "virbr", "cni", "flannel", "kube"
    ];

    private static readonly string[] DeprioritizedPrefixes =
    [
        "wg", "tun", "tap", "tailscale", "zt"
    ];

    private readonly int _port;

    public NetworkService(int port)
    {
        _port = port;
    }

    public int Port => _port;

    public NetworkInfoDto GetNetworkInfo()
    {
        var candidates = new List<(NetworkInterfaceDto Dto, int Score, bool IsDeprioritized)>();
        var seenIps = new HashSet<string>(StringComparer.Ordinal);

        try
        {
            foreach (var ni in NetworkInterface.GetAllNetworkInterfaces())
            {
                if (ni.OperationalStatus != OperationalStatus.Up)
                {
                    continue;
                }

                if (ni.NetworkInterfaceType == NetworkInterfaceType.Loopback)
                {
                    continue;
                }

                var name = ni.Name ?? string.Empty;
                var nameLower = name.ToLowerInvariant();

                if (nameLower == "lo" || StartsWithAny(nameLower, IgnoredPrefixes))
                {
                    continue;
                }

                var isDeprioritized =
                    ni.NetworkInterfaceType == NetworkInterfaceType.Tunnel ||
                    StartsWithAny(nameLower, DeprioritizedPrefixes);

                IPInterfaceProperties properties;
                try
                {
                    properties = ni.GetIPProperties();
                }
                catch
                {
                    continue;
                }

                foreach (var unicast in properties.UnicastAddresses)
                {
                    var address = unicast.Address;
                    if (address.AddressFamily != AddressFamily.InterNetwork)
                    {
                        continue;
                    }

                    if (IPAddress.IsLoopback(address))
                    {
                        continue;
                    }

                    var bytes = address.GetAddressBytes();
                    if (bytes[0] == 0 || (bytes[0] == 169 && bytes[1] == 254))
                    {
                        continue;
                    }

                    var ip = address.ToString();
                    if (!seenIps.Add(ip))
                    {
                        continue;
                    }

                    var rfc1918Score = GetRfc1918Score(bytes);
                    var isRfc1918 = rfc1918Score > 5;
                    var ifaceScore = GetInterfaceScore(nameLower, ni.NetworkInterfaceType, isDeprioritized);
                    var isPreferredName =
                        nameLower.StartsWith("eth", StringComparison.Ordinal) ||
                        nameLower.StartsWith("en", StringComparison.Ordinal) ||
                        nameLower.StartsWith("wl", StringComparison.Ordinal);

                    var dto = new NetworkInterfaceDto(
                        Name: name,
                        Ip: ip,
                        Url: $"http://{ip}:{_port}",
                        IsPreferred: !isDeprioritized && (isPreferredName || isRfc1918));

                    candidates.Add((dto, ifaceScore + rfc1918Score, isDeprioritized));
                }
            }
        }
        catch
        {
            // Fallback to loopback below when network enumeration is unavailable.
        }

        var ordered = candidates
            .OrderByDescending(x => x.Score)
            .ThenBy(x => x.Dto.Name, StringComparer.OrdinalIgnoreCase)
            .ThenBy(x => x.Dto.Ip, StringComparer.Ordinal)
            .ToList();

        var defaultCandidate = ordered.FirstOrDefault(x => !x.IsDeprioritized);
        var defaultIp = defaultCandidate.Dto?.Ip ?? "127.0.0.1";
        var interfaces = ordered.Select(x => x.Dto).ToList();
        if (interfaces.Count == 0)
        {
            interfaces.Add(new NetworkInterfaceDto("lo", "127.0.0.1", $"http://127.0.0.1:{_port}", true));
        }

        return new NetworkInfoDto(
            Port: _port,
            DefaultIp: defaultIp,
            JoinBaseUrl: $"http://{defaultIp}:{_port}",
            Interfaces: interfaces);
    }

    public string GenerateQrSvg(string text)
    {
        var safeText = string.IsNullOrWhiteSpace(text) ? $"http://127.0.0.1:{_port}" : text;
        var qr = QrCode.EncodeText(safeText, QrCode.Ecc.Medium);
        return qr.ToSvgString(2);
    }

    public string GenerateQrTerminal(string text)
    {
        const int border = 2;
        var safeText = string.IsNullOrWhiteSpace(text) ? $"http://127.0.0.1:{_port}" : text;
        var qr = QrCode.EncodeText(safeText, QrCode.Ecc.Medium);
        var size = qr.Size;
        var end = size + border;
        var sb = new StringBuilder();

        for (var y = -border; y < end; y += 2)
        {
            for (var x = -border; x < end; x++)
            {
                // Draw light modules as foreground blocks so codes scan cleanly on dark terminals.
                var topLight = !qr.GetModule(x, y);
                var bottomLight = (y + 1 < end) && !qr.GetModule(x, y + 1);

                sb.Append((topLight, bottomLight) switch
                {
                    (true, true) => '█',
                    (true, false) => '▀',
                    (false, true) => '▄',
                    _ => ' '
                });
            }

            if (y + 2 < end)
            {
                sb.Append('\n');
            }
        }

        return sb.ToString();
    }

    private static bool StartsWithAny(string value, string[] prefixes)
    {
        foreach (var prefix in prefixes)
        {
            if (value.StartsWith(prefix, StringComparison.Ordinal))
            {
                return true;
            }
        }

        return false;
    }

    private static int GetRfc1918Score(byte[] bytes)
    {
        if (bytes[0] == 192 && bytes[1] == 168)
        {
            return 30;
        }

        if (bytes[0] == 10)
        {
            return 25;
        }

        if (bytes[0] == 172 && bytes[1] >= 16 && bytes[1] <= 31)
        {
            return 20;
        }

        return 5;
    }

    private static int GetInterfaceScore(string nameLower, NetworkInterfaceType type, bool isDeprioritized)
    {
        if (isDeprioritized)
        {
            return -50;
        }

        if (nameLower.StartsWith("eth", StringComparison.Ordinal) ||
            nameLower.StartsWith("en", StringComparison.Ordinal))
        {
            return 45;
        }

        if (nameLower.StartsWith("wl", StringComparison.Ordinal))
        {
            return 40;
        }

        return type switch
        {
            NetworkInterfaceType.Ethernet => 30,
            NetworkInterfaceType.Wireless80211 => 28,
            _ => 10
        };
    }
}
