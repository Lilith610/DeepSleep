package com.deepsleep.app;

import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.DocumentsContract;
import android.provider.Settings;
import android.webkit.MimeTypeMap;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Comparator;

/**
 * 工作区：工作模式产生的文件直接落在公共下载目录，卸载应用不会丢。
 * 目录：/sdcard/Download/DeepSleep-Workspace
 *
 * 所有路径参数都会先做规范化，禁止跳出 workspace。
 */
public final class AppWorkspace {

    public static final String DIR_NAME = "workspace";
    private static final long MAX_READ = 4L * 1024L * 1024L;

    private AppWorkspace() {}

    public static File dir(Context context) {
        File root = new File(Environment.getExternalStoragePublicDirectory(
                Environment.DIRECTORY_DOWNLOADS), "DeepSleep-Workspace");
        if (!root.exists()) {
            //noinspection ResultOfMethodCallIgnored
            root.mkdirs();
        }
        // 旧版私有工作区里的文件顺手迁移到下载目录，升级后不丢。
        try {
            File legacy = new File(context.getFilesDir(), DIR_NAME);
            if (legacy.isDirectory() && !legacy.getCanonicalPath().equals(root.getCanonicalPath())) {
                File[] old = legacy.listFiles();
                if (old != null) {
                    for (File child : old) {
                        File dest = new File(root, child.getName());
                        if (!dest.exists()) copyTree(child, dest);
                    }
                }
            }
        } catch (Throwable ignored) {
            // 迁移失败不影响继续使用新目录。
        }
        return root;
    }

    /** 把用户给的相对路径安全地解析到 workspace 内。 */
    static File resolve(Context context, String relative) {
        File root = dir(context);
        String cleaned = relative == null ? "" : relative.replace('\\', '/');
        while (cleaned.startsWith("/")) cleaned = cleaned.substring(1);
        File target = new File(root, cleaned);
        try {
            String rootPath = root.getCanonicalPath();
            String targetPath = target.getCanonicalPath();
            if (!targetPath.equals(rootPath) && !targetPath.startsWith(rootPath + File.separator)) {
                return null;
            }
        } catch (Exception e) {
            return null;
        }
        return target;
    }

    public static String listJson(Context context) {
        try {
            JSONObject result = new JSONObject();
            File root = dir(context);
            result.put("ok", true);
            result.put("root", root.getAbsolutePath());
            JSONArray files = new JSONArray();
            File[] children = root.listFiles();
            if (children != null) {
                Arrays.sort(children, Comparator.comparingLong(File::lastModified).reversed());
                for (File child : children) {
                    JSONObject item = new JSONObject();
                    item.put("name", child.getName());
                    item.put("path", child.getName());
                    item.put("size", child.isDirectory() ? 0 : child.length());
                    item.put("modified", child.lastModified());
                    item.put("isDir", child.isDirectory());
                    files.put(item);
                }
            }
            result.put("files", files);
            return result.toString();
        } catch (Exception e) {
            return error(e);
        }
    }

    public static String read(Context context, String relative) {
        File file = resolve(context, relative);
        if (file == null || !file.isFile()) return error("文件不存在或路径越界");
        if (file.length() > MAX_READ) return error("文件太大（超过 4 MB），请导出后查看");
        try (InputStream in = new FileInputStream(file);
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int read;
            while ((read = in.read(buffer)) > 0) out.write(buffer, 0, read);
            JSONObject result = new JSONObject();
            result.put("ok", true);
            result.put("path", relative);
            result.put("size", file.length());
            result.put("content", out.toString(StandardCharsets.UTF_8.name()));
            return result.toString();
        } catch (Exception e) {
            return error(e);
        }
    }

    public static String write(Context context, String relative, String content) {
        File file = resolve(context, relative);
        if (file == null) return error("路径越界");
        try {
            File parent = file.getParentFile();
            if (parent != null && !parent.exists()) {
                //noinspection ResultOfMethodCallIgnored
                parent.mkdirs();
            }
            try (FileOutputStream out = new FileOutputStream(file, false)) {
                out.write((content == null ? "" : content).getBytes(StandardCharsets.UTF_8));
            }
            JSONObject result = new JSONObject();
            result.put("ok", true);
            result.put("path", relative);
            result.put("size", file.length());
            return result.toString();
        } catch (Exception e) {
            return error(e);
        }
    }

    public static String delete(Context context, String relative) {
        File file = resolve(context, relative);
        if (file == null) return error("路径越界");
        File root = dir(context);
        if (file.getAbsolutePath().equals(root.getAbsolutePath())) return error("不能删除根目录");
        boolean ok = deleteRecursive(file);
        try {
            JSONObject result = new JSONObject();
            result.put("ok", ok);
            result.put("path", relative);
            return result.toString();
        } catch (Exception e) {
            return error(e);
        }
    }

    private static boolean deleteRecursive(File file) {
        if (file.isDirectory()) {
            File[] children = file.listFiles();
            if (children != null) {
                for (File child : children) deleteRecursive(child);
            }
        }
        return file.delete();
    }

    /** 打开「下载/DeepSleep-Workspace」；没有所有文件权限时先去授权。 */
    public static String openFolder(Context context, boolean forceExport) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
                    && !Environment.isExternalStorageManager()) {
                try {
                    Intent grant = new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION);
                    grant.setData(Uri.parse("package:" + context.getPackageName()));
                    grant.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    context.startActivity(grant);
                    Toast.makeText(context, "请允许 DeepSleep 访问所有文件，授权后回来再点一次", Toast.LENGTH_LONG).show();
                } catch (Throwable ignored) {
                    Toast.makeText(context, "请在系统设置里允许 DeepSleep 访问所有文件", Toast.LENGTH_LONG).show();
                }
                return error("请先授予所有文件访问权限");
            }
            File root = dir(context);
            if (!root.exists() && !root.mkdirs()) {
                Toast.makeText(context, "无法创建下载目录，请检查文件访问权限", Toast.LENGTH_LONG).show();
                return error("无法创建 " + root.getAbsolutePath());
            }
            if (forceExport) {
                File target = new File(Environment.getExternalStoragePublicDirectory(
                        Environment.DIRECTORY_DOWNLOADS), "DeepSleep-Workspace");
                if (!root.getAbsolutePath().equals(target.getAbsolutePath())) {
                    try { copyTree(root, target); } catch (Throwable ignored) {}
                }
            }
            Uri uri = DocumentsContract.buildDocumentUri(
                    "com.android.externalstorage.documents",
                    "primary:" + Environment.DIRECTORY_DOWNLOADS + "/DeepSleep-Workspace");
            // 先尝试让系统文件管理器直接显示目录；不认 directory 类型时退回系统目录选择器。
            Intent direct = new Intent(Intent.ACTION_VIEW);
            direct.setDataAndType(uri, "vnd.android.document/directory");
            direct.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                    | Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            if (direct.resolveActivity(context.getPackageManager()) != null) {
                context.startActivity(Intent.createChooser(direct, "打开工作目录")
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            } else {
                Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                picker.putExtra("android.provider.extra.INITIAL_URI", uri);
                picker.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                        | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                        | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                        | Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(picker);
                Toast.makeText(context, "请选择 DeepSleep-Workspace 文件夹", Toast.LENGTH_LONG).show();
            }
            JSONObject result = new JSONObject();
            result.put("ok", true);
            result.put("root", root.getAbsolutePath());
            result.put("exported", false);
            return result.toString();
        } catch (Exception e) {
            return error(e);
        }
    }

    private static void copyTree(File from, File to) throws Exception {
        if (from.isDirectory()) {
            //noinspection ResultOfMethodCallIgnored
            to.mkdirs();
            File[] children = from.listFiles();
            if (children != null) {
                for (File child : children) copyTree(child, new File(to, child.getName()));
            }
            return;
        }
        try (InputStream in = new FileInputStream(from);
             OutputStream out = new FileOutputStream(to)) {
            byte[] buffer = new byte[8192];
            int read;
            while ((read = in.read(buffer)) > 0) out.write(buffer, 0, read);
        }
    }

    static String guessMime(String name) {
        String ext = name != null && name.contains(".")
                ? name.substring(name.lastIndexOf('.') + 1).toLowerCase() : "";
        String mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        return mime == null ? "application/octet-stream" : mime;
    }

    private static String error(Exception e) {
        return error(e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage());
    }

    private static String error(String message) {
        try {
            JSONObject result = new JSONObject();
            result.put("ok", false);
            result.put("error", message);
            return result.toString();
        } catch (Exception ignored) {
            return "{\"ok\":false}";
        }
    }
}
