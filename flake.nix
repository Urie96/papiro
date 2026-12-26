{
  inputs = {
    devshell.url = "github:urie96/devshell";
    nixpkgs.follows = "devshell/nixpkgs";
  };

  outputs =
    {
      nixpkgs,
      devshell,
      ...
    }@inputs:
    let
      supportedSystems = [
        "x86_64-linux"
        "aarch64-linux"
        "aarch64-darwin"
      ];

      forEachSupportedSystem =
        f:
        nixpkgs.lib.genAttrs supportedSystems (
          system:
          f {
            inherit system;
            pkgs = import nixpkgs { inherit system; };
          }
        );

      # ocrmypdf CLI with the RapidOCR (PP-OCRv6) plugin instead of Tesseract.
      # Same pinned plugin (Urie96/ocrmypdf-paddle-plugin, package
      # ocrmypdf-rapidocr) as the nixos-config paperless module.
      ocrmypdfRapidocr =
        pkgs:
        let
          # OCRmyPDF 17.13's builtin tesseract plugin unconditionally runs
          # `tesseract --version` in check_options, even when another engine is
          # selected. A stub satisfies that check without pulling tesseract and
          # its ~1 GiB tessdata closure into the build.
          tesseractStub = pkgs.writeShellScriptBin "tesseract" ''
            case "''${1:-}" in
              --list-langs) printf 'List of available languages:\neng\n' ;;
              *) echo "tesseract 5.5.5" ;;
            esac
          '';

          # Override ocrmypdf in the scope so both the CLI and the plugin's
          # dependency graph use the tesseract-free build.
          ps = pkgs.python3.pkgs.overrideScope (
            _final: prev: {
              ocrmypdf = (prev.ocrmypdf.override { tesseract = tesseractStub; }).overrideAttrs (_: {
                # buildPythonPackage maps doCheck -> doInstallCheck; disable both
                # so the tesseract-backed test suite is not run against the stub.
                doCheck = false;
                doInstallCheck = false;
              });
            }
          );
          plugin = ps.buildPythonPackage {
            pname = "ocrmypdf-rapidocr";
            version = "0.3.0";
            pyproject = true;
            src = pkgs.fetchFromGitHub {
              owner = "Urie96";
              repo = "ocrmypdf-paddle-plugin";
              rev = "a0c11cd5065cba357d4e2305c79b3eae4c949380";
              hash = "sha256-5GEwFt27cZEdKH1jE7BvytuHmdaQUY/BkyqOg8sufS4=";
            };
            build-system = [ ps.setuptools ];
            dependencies = with ps; [
              ocrmypdf
              rapidocr
              onnxruntime
              pillow
            ];
            nativeCheckInputs = [ ps.pytest ];
            doCheck = true;
            pythonImportsCheck = [ "ocrmypdf_rapidocr" ];
          };
        in
        pkgs.writeShellApplication {
          name = "ocrmypdf";
          text = ''
            export PYTHONNOUSERSITE=1
            export PYTHONPATH=${
              ps.makePythonPath [
                ps.ocrmypdf
                plugin
              ]
            }
            exec ${ps.python}/bin/python -m ocrmypdf "$@"
          '';
        };
    in
    {
      devShells = forEachSupportedSystem (
        { pkgs, system }:
        {
          default = devshell.lib.mkShell {
            inherit inputs pkgs;
            modules = [
              {
                languages = {
                  rust.enable = true;
                  javascript.enable = true;
                  python.enable = true;
                };
                packages = with pkgs; [
                  poppler-utils
                  qpdf
                  imagemagick
                  (ocrmypdfRapidocr pkgs)
                ];
                # Temporary local-testing defaults.
                env = {
                  PAPIRO_ADMIN_USER = "admin";
                  PAPIRO_ADMIN_PASSWORD = "change-me-please";
                  PAPIRO_DATA = "data";
                  PAPIRO_CONSUME = "consume";
                  PAPIRO_WEB_DIR = "web/dist";
                  PAPIRO_OCR_SCRIPT = "${./scripts/ocr-ocrmypdf.sh}";

                  PAPIRO_LLM_PROVIDER = "openai";
                  PAPIRO_LLM_BASE_URL = "https://api.deepseek.com";
                  PAPIRO_LLM_MODEL = "deepseek-flash";
                  PAPIRO_LLM_AUTO = "true";
                  # 不要把真实 key 提交进仓库，测试时临时设置：
                  # PAPIRO_LLM_API_KEY = "sk-...";
                };

                enterShell = ''
                  export PAPIRO_LLM_API_KEY=$DEEPSEEK_API_KEY
                '';
              }
            ];
          };
        }
      );
    };
}
