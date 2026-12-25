using System.IO;
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEngine;

public static class WebGLBuild
{
    public static void Build()
    {
        PlayerSettings.productName = "Arena Strike";
        PlayerSettings.bundleVersion = "0.1.0-web";
        PlayerSettings.WebGL.compressionFormat = WebGLCompressionFormat.Gzip;
        PlayerSettings.WebGL.decompressionFallback = true; // works on hosts that cannot send Content-Encoding (GitHub Pages)
        PlayerSettings.WebGL.dataCaching = true;
        PlayerSettings.WebGL.threadsSupport = false;
        PlayerSettings.WebGL.exceptionSupport = WebGLExceptionSupport.FullWithoutStacktrace;
        PlayerSettings.WebGL.initialMemorySize = 512;
        PlayerSettings.WebGL.memoryGrowthMode = WebGLMemoryGrowthMode.Geometric;
        PlayerSettings.SetUseDefaultGraphicsAPIs(BuildTarget.WebGL, true);
        PlayerSettings.runInBackground = true;

        var scenes = new System.Collections.Generic.List<string>();
        foreach (var s in EditorBuildSettings.scenes) if (s.enabled) scenes.Add(s.path);
        Directory.CreateDirectory(@"C:\sbapk\web_out");

        var opts = new BuildPlayerOptions
        {
            scenes = scenes.ToArray(),
            locationPathName = @"C:\sbapk\web_out\ArenaStrikeWeb",
            target = BuildTarget.WebGL,
            targetGroup = BuildTargetGroup.WebGL,
            options = BuildOptions.None
        };
        // WebGL2 cannot run the deferred PC renderer: use the Mobile (forward) URP asset, like the phone build
        var mobileRp = AssetDatabase.LoadAssetAtPath<UnityEngine.Rendering.RenderPipelineAsset>("Assets/Settings/Mobile_RPAsset.asset");
        int oldLevel = QualitySettings.GetQualityLevel();
        for (int i = 0; i < QualitySettings.names.Length; i++) { QualitySettings.SetQualityLevel(i, false); QualitySettings.renderPipeline = mobileRp; }
        UnityEngine.Rendering.GraphicsSettings.defaultRenderPipeline = mobileRp;
        QualitySettings.SetQualityLevel(oldLevel, false);
        Debug.Log("[WebGLBuild] using render pipeline " + mobileRp);
        var report = BuildPipeline.BuildPlayer(opts);
        AssetDatabase.SaveAssets();
        Debug.Log("[WebGLBuild] result: " + report.summary.result + " errors=" + report.summary.totalErrors);
        EditorApplication.Exit(report.summary.result == BuildResult.Succeeded ? 0 : 1);
    }
}
