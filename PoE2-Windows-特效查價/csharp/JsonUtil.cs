using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using System.Web.Script.Serialization;

static class JsonUtil {
  static readonly JavaScriptSerializer Serializer = CreateSerializer();

  static JavaScriptSerializer CreateSerializer() {
    JavaScriptSerializer serializer = new JavaScriptSerializer();
    serializer.MaxJsonLength = int.MaxValue;
    serializer.RecursionLimit = 64;
    return serializer;
  }

  public static object Parse(string text) {
    if (string.IsNullOrEmpty(text)) return null;
    return Serializer.DeserializeObject(text);
  }

  public static string Serialize(object value) {
    return Serializer.Serialize(value);
  }

  public static Dictionary<string, object> AsDict(object value) {
    return value as Dictionary<string, object>;
  }

  public static IList AsList(object value) {
    if (value == null) return new object[0];
    IList list = value as IList;
    if (list != null) return list;
    Array array = value as Array;
    if (array != null) return array;
    return new object[] { value };
  }

  public static object Get(object value, string key) {
    Dictionary<string, object> dict = AsDict(value);
    if (dict == null || key == null) return null;
    object found;
    if (dict.TryGetValue(key, out found)) return found;
    return null;
  }

  public static string Str(object value) {
    if (value == null) return "";
    return Convert.ToString(value, CultureInfo.InvariantCulture);
  }

  public static bool Bool(object value) {
    if (value == null) return false;
    if (value is bool) return (bool)value;
    string text = Str(value);
    if (string.Equals(text, "true", StringComparison.OrdinalIgnoreCase)) return true;
    if (string.Equals(text, "false", StringComparison.OrdinalIgnoreCase)) return false;
    int number;
    if (int.TryParse(text, NumberStyles.Integer, CultureInfo.InvariantCulture, out number)) return number != 0;
    return false;
  }

  public static int Int(object value, int fallback) {
    if (value == null) return fallback;
    try { return Convert.ToInt32(value, CultureInfo.InvariantCulture); } catch { return fallback; }
  }

  public static long Long(object value, long fallback) {
    if (value == null) return fallback;
    try { return Convert.ToInt64(value, CultureInfo.InvariantCulture); } catch { return fallback; }
  }

  public static double? Number(object value) {
    if (value == null) return null;
    try { return Convert.ToDouble(value, CultureInfo.InvariantCulture); } catch { return null; }
  }

  public static bool Has(object value, string key) {
    Dictionary<string, object> dict = AsDict(value);
    return dict != null && dict.ContainsKey(key) && dict[key] != null;
  }

  public static string Quote(string text) {
    if (text == null) return "null";
    StringBuilder builder = new StringBuilder(text.Length + 8);
    builder.Append('"');
    for (int i = 0; i < text.Length; i++) {
      char ch = text[i];
      switch (ch) {
        case '"': builder.Append("\\\""); break;
        case '\\': builder.Append("\\\\"); break;
        case '\b': builder.Append("\\b"); break;
        case '\f': builder.Append("\\f"); break;
        case '\n': builder.Append("\\n"); break;
        case '\r': builder.Append("\\r"); break;
        case '\t': builder.Append("\\t"); break;
        default:
          if (ch < 32) builder.AppendFormat(CultureInfo.InvariantCulture, "\\u{0:x4}", (int)ch);
          else builder.Append(ch);
          break;
      }
    }
    builder.Append('"');
    return builder.ToString();
  }
}
